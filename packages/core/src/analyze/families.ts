// Names with a value that changes every run, so that no history can build up (design 1.6). It is
// only reported: families are never used as ids.
import { compare } from '../ingest/normalize.js';
import { RULES } from './fingerprint.js';

const RUNS = 10;
const ONCE = 20;
const SPREAD = 3;
const PRESENT = 5;

/** The ids that one run listed. Records of one run count as one. */
export interface Listed {
  runId: string;
  ids: readonly string[];
}

export interface UnstableName {
  suite: string;
  classname: string;
  family: string;
  /** Its ids in the last runs. */
  ids: number;
  /** Up to 3 of its names. */
  samples: string[];
  /** For `identity.normalize`, or null when no rule knows the value that changes. */
  suggestion: { pattern: string; replace: string } | null;
}

/** Every number is replaced, also the short ones that fingerprints keep. */
const volatile = (name: string): string =>
  RULES.reduce((text, rule) => text.replace(rule.pattern, rule.replace), name).replace(
    /\d+/g,
    '<n>',
  );

const PLACEHOLDERS: Record<string, string> = {
  '<n>': '\\d+',
  '<uuid>': '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}',
  '<time>': '\\d{4}-\\d\\d-\\d\\d[T ][\\d:.]+(?:Z|[+-]\\d\\d:?\\d\\d)?',
  '<hex>': '[0-9a-fA-F]+',
  '<addr>': '0x[0-9a-fA-F]+',
};

/** A longer name gets no suggestion. */
const SUGGEST_UP_TO = 500;

function suggest(name: string): UnstableName['suggestion'] {
  // A name is outside text. A placeholder written in it, or two side by side, would make a
  // pattern that takes longer than can be waited for.
  if (name.length > SUGGEST_UP_TO || /<[a-z]+>/.test(name)) return null;
  const replace = volatile(name);
  if (replace === name || replace.includes('><')) return null;
  const pattern = replace
    .split(/(<[a-z]+>)/)
    .map((part) => PLACEHOLDERS[part] ?? part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('');
  // Offered only if it does what it says.
  if (name.replace(new RegExp(pattern, 'g'), () => replace) !== replace) return null;
  return { pattern, replace: replace.replaceAll('$', '$$$$') };
}

/** `runs` in record order. */
export function unstableNames(runs: readonly Listed[]): UnstableName[] {
  const byRun = new Map<string, (readonly string[])[]>();
  for (const { runId, ids } of runs) {
    const lists = byRun.get(runId) ?? [];
    byRun.delete(runId); // the latest record places its run
    byRun.set(runId, [...lists, ids]);
  }
  const last = [...byRun.values()].slice(-RUNS);
  // Both rules below need this many runs.
  if (last.length < SPREAD) return [];
  // The usual case, and cheap to see: every run listed the same tests.
  const written = new Set(last.map((lists) => lists.map((l) => l.join('\n')).join('\n')));
  if (written.size < 2) return [];

  // By id: the one run it is in, or null for more than one.
  const seen = new Map<string, number | null>();
  last.forEach((lists, run) => {
    for (const ids of lists) {
      for (const id of ids) {
        const before = seen.get(id);
        if (before === undefined) seen.set(id, run);
        else if (before !== run) seen.set(id, null);
      }
    }
  });

  interface Family {
    parts: [string, string, string];
    names: string[];
    once: number;
    spread: Set<number>;
    again: boolean;
  }
  const families = new Map<string, Family>();
  for (const [id, run] of seen) {
    const [suite, classname, name] = JSON.parse(id) as [string, string, string];
    const family = volatile(name.replace(/[[(].*/s, ''));
    const key = JSON.stringify([suite, classname, family]);
    let found = families.get(key);
    if (!found) {
      found = {
        parts: [suite, classname, family],
        names: [],
        once: 0,
        spread: new Set(),
        again: false,
      };
      families.set(key, found);
    }
    found.names.push(name);
    if (run === null) found.again = true;
    else {
      found.once++;
      found.spread.add(run);
    }
  }

  return [...families]
    .filter(
      ([, { once, spread, again }]) =>
        (once > ONCE && spread.size >= SPREAD) || (!again && spread.size >= PRESENT),
    )
    .sort(([a], [b]) => compare(a, b))
    .map(([, { parts, names }]) => {
      const [suite, classname, family] = parts;
      const samples = names.sort(compare).slice(0, 3);
      return {
        suite,
        classname,
        family,
        ids: names.length,
        samples,
        suggestion: suggest(samples[0] as string),
      };
    });
}
