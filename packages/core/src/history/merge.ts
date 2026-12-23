// Several copies of a history become one (design 8.4), with the checks that apply when it is read.
import { createHash } from 'node:crypto';
import { SettingsError } from '../analyze/settings.js';
import { compare } from '../ingest/normalize.js';
import { comparePositions, type History, positionOf } from './format.js';
import type { NewRecord, RunRecord } from './record.js';

/** The records of one run, without any history (design 8.1). */
export const recordOnly = ({ record, list }: NewRecord, generation: number): History => ({
  kind: 'record',
  generation,
  jobKey: record.key.jobKey,
  cutoff: null,
  oldRuns: 0,
  old: new Map(),
  lists: new Map(record.tests.kind === 'reported' ? [[record.tests.testList, list]] : []),
  records: [record],
});

const oldHash = (history: History): string =>
  createHash('sha256')
    .update(JSON.stringify([...history.old].sort(([a], [b]) => compare(a, b))))
    .digest('hex');

/** Which full history gives the old counts: a total order, so that the choice never depends on it. */
function later(a: History, b: History): History {
  const byCutoff =
    a.cutoff && b.cutoff
      ? comparePositions(a.cutoff, b.cutoff)
      : Number(a.cutoff !== null) - Number(b.cutoff !== null);
  return (byCutoff || a.oldRuns - b.oldRuns || compare(oldHash(a), oldHash(b))) >= 0 ? a : b;
}

/** Old counts are never added up: two histories have most of their old runs in common. */
export function mergeHistories(histories: readonly [History, ...History[]]): History {
  const [first] = histories;
  const same = (h: History) =>
    h.generation === first.generation && JSON.stringify(h.jobKey) === JSON.stringify(first.jobKey);
  if (!histories.every(same)) throw new Error('histories of two job keys or generations');

  const full = histories.filter((h) => h.kind === 'full');
  const base = full.length > 0 ? full.reduce(later) : null;
  const cutoff = base?.cutoff ?? null;
  const records = new Map<string, RunRecord>();
  for (const record of histories.flatMap((h) => h.records)) {
    if (cutoff && comparePositions(positionOf(record), cutoff) <= 0) continue;
    const copy = records.get(record.recordId);
    // Copies are equal. If they are not, the choice still must not depend on the order.
    if (copy && compare(JSON.stringify(copy), JSON.stringify(record)) <= 0) continue;
    records.set(record.recordId, record);
  }
  const sorted = [...records.values()].sort((a, b) =>
    comparePositions(positionOf(a), positionOf(b)),
  );
  const lists = new Map<string, string[]>();
  for (const record of sorted) {
    if (record.tests.kind === 'none') continue;
    const name = record.tests.testList;
    const ids = histories.find((h) => h.lists.has(name))?.lists.get(name);
    if (ids) lists.set(name, ids);
  }
  return {
    kind: base ? 'full' : 'record',
    generation: first.generation,
    jobKey: first.jobKey,
    cutoff,
    oldRuns: base?.oldRuns ?? 0,
    old: new Map(base?.old),
    lists,
    records: sorted,
  };
}

/**
 * One warning for each run attempt whose result sets can't be told apart (design 2.6). One warning
 * is enough to stop every comparison in the raw window.
 */
export function collisions(records: readonly RunRecord[]): string[] {
  const attempts = new Map<string, Map<string, RunRecord>>();
  for (const record of records) {
    const { runId, runAttempt, jobKey } = record.key;
    const key = JSON.stringify([runId, runAttempt, jobKey]);
    const found = attempts.get(key) ?? new Map<string, RunRecord>();
    attempts.set(key, found.set(record.recordId, record));
  }
  return [...attempts.values()].flatMap((found) => {
    const group = [...found.values()];
    const shards = new Map<string | null, number>();
    for (const { key } of group) shards.set(key.shard, (shards.get(key.shard) ?? 0) + 1);
    const alike = group.filter(({ key }) =>
      key.shard === null || shards.has(null) ? group.length > 1 : (shards.get(key.shard) ?? 0) > 1,
    );
    const [one] = alike;
    if (!one) return [];
    const { runId, runAttempt, jobKey } = one.key;
    return [
      `${alike.length} result sets from job "${jobKey.job ?? 'unknown'}" in run ${runId} (attempt ${runAttempt}) look identical.\n` +
        "flakehound can't tell which environment each came from, so it ignored them for history.\n" +
        'Fix: add this input to the flakehound step:\n' +
        // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub expression syntax, shown as written
        '    environment: ${{ toJSON(matrix) }}\n' +
        'If this job calls flakehound more than once, pass all report files to one call instead.',
    ];
  });
}

export interface Alias {
  from: [suite: string, classname: string, name: string];
  to: [suite: string, classname: string, name: string];
}

/** The id that an id has today. Stored records keep the one they were written with (design 1.7). */
export function aliasMap(aliases: readonly Alias[]): (id: string) => string {
  const next = new Map<string, string>();
  for (const { from, to } of aliases) {
    const [old, now] = [JSON.stringify(from), JSON.stringify(to)];
    const other = next.get(old);
    if (other !== undefined && other !== now) {
      throw new SettingsError(`two aliases for ${old}: ${other} and ${now}`);
    }
    next.set(old, now);
  }
  const ends = new Map<string, string>();
  for (const start of next.keys()) {
    const chain = new Set<string>();
    let id = start;
    while (next.has(id) && !ends.has(id)) {
      if (chain.has(id)) {
        throw new SettingsError(`aliases form a loop: ${[...chain, id].join(' -> ')}`);
      }
      chain.add(id);
      id = next.get(id) as string;
    }
    const end = ends.get(id) ?? id;
    for (const link of chain) ends.set(link, end);
  }
  return (id) => ends.get(id) ?? id;
}
