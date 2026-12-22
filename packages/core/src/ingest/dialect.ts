// What differs between runners, design 3.1, 3.2 and 3.7.
import type { Attempt, Dialect, Outcome } from './model.js';
import { SUITE_SEPARATOR, type TestId } from './normalize.js';
import type { RawCase, Signs } from './xml.js';

const rootName = (signs: Signs, name: string) =>
  signs.rootTag === 'testsuites' && signs.rootAttributes.name === name;

const SIGNS: Record<Exclude<Dialect, 'generic'>, (signs: Signs) => boolean> = {
  vitest: (s) => rootName(s, 'vitest tests'),
  jest: (s) => rootName(s, 'jest tests'),
  pytest: (s) => rootName(s, 'pytest tests'),
  nextest: (s) => s.rootTag === 'testsuites' && s.rootAttributes.uuid !== undefined,
  gotestsum: (s) => s.goVersion,
  surefire: (s) =>
    s.rootAttributes['xsi:noNamespaceSchemaLocation']?.endsWith('surefire-test-report.xsd') ??
    false,
  playwright: (s) => rootName(s, '') && s.rootAttributes.id === '',
};

export function chooseDialect(
  signs: Signs,
  byHand?: Dialect,
): { dialect: Dialect; reason: string } {
  if (byHand) return { dialect: byHand, reason: 'set by hand' };
  const found = (Object.keys(SIGNS) as (keyof typeof SIGNS)[]).filter((d) => SIGNS[d](signs));
  const [only] = found;
  if (only && found.length === 1) return { dialect: only, reason: `signs of ${only}` };
  return {
    dialect: 'generic',
    reason: found.length === 0 ? 'no sign of a known runner' : `signs of ${found.join(' and ')}`,
  };
}

export interface Identity {
  /** `suite` is null when it holds all enclosing suites. */
  id: { suite: string | null; classname: string; name: string };
  /** The suite comes from the suite element, so it is the same for every test in it. */
  shared: boolean;
  paths: (keyof TestId)[];
  /** The source file, when the report gives one. It is not part of the id. */
  file: string | null;
}

export function identify(dialect: Dialect, testcase: RawCase): Identity {
  const { classname, name, file, suites } = testcase;
  const suite = suites.at(-1)?.name ?? '';
  const shared = true;
  switch (dialect) {
    case 'generic':
      return { id: { suite: null, classname, name }, shared, paths: [], file };
    case 'vitest':
      return {
        id: { suite, classname, name },
        shared,
        paths: ['suite', 'classname'],
        file: file ?? classname,
      };
    case 'playwright': {
      // The suite is a file and `hostname` is the browser project. Other runners write the machine.
      const project = suites.at(-1)?.hostname;
      return {
        id: {
          suite: project ? `${suite}${SUITE_SEPARATOR}${project}` : suite,
          classname,
          name,
        },
        shared,
        paths: ['suite', 'classname'],
        file: file ?? classname,
      };
    }
    case 'jest':
      // Without addFileAttribute the suite name is the first describe title, which is not a path.
      return file === null
        ? { id: { suite, classname, name }, shared, paths: [], file }
        : { id: { suite: file, classname, name }, shared: false, paths: ['suite'], file };
    default:
      return { id: { suite, classname, name }, shared, paths: [], file };
  }
}

const failing = ({ results }: RawCase): boolean =>
  results.some((r) => r.tag === 'failure' || r.tag === 'error');

/** An entry that is not a test, design 3.6. */
export function isRunProblem(dialect: Dialect, testcase: RawCase): boolean {
  const { classname, name, suites } = testcase;
  const suite = suites.at(-1)?.name ?? '';
  switch (dialect) {
    case 'vitest':
      // A file that fails to load, or a hook outside every describe, is named after the file.
      return suite === 'vitest unhandled errors' || (name === classname && failing(testcase));
    case 'jest':
      return (
        classname.trim() === 'Test suite failed to run' ||
        name.trimStart().startsWith('Test execution failure')
      );
    case 'pytest':
      return (
        (classname === 'pytest' && name === 'internal') ||
        testcase.results.some((r) => r.message === 'collection failure')
      );
    case 'gotestsum':
      // The package failed outside its tests. A test's classname is its package.
      return name === 'TestMain' && classname === '';
    case 'nextest':
      return suite.startsWith('@setup-script:');
    default:
      return false;
  }
}

/**
 * A failed Vitest describe hook is written like a test named after the block. The only sign is that
 * other names in the file start with that name. The result tells whether an id is such a block.
 */
export function findBlockNames(ids: TestId[]): (id: TestId) => boolean {
  const key = ({ suite, classname, name }: TestId) => `${suite}\0${classname}\0${name}`;
  const sorted = ids.map(key).sort();
  return (id) => {
    const prefix = `${key(id)} > `;
    let low = 0;
    let high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((sorted[middle] as string) < prefix) low = middle + 1;
      else high = middle;
    }
    return sorted[low]?.startsWith(prefix) ?? false;
  };
}

/** One test case of one report. */
export interface Entry {
  id: TestId;
  file: string | null;
  attempts: [Attempt, ...Attempt[]];
  reported: Outcome;
  /** The `testsuite` element it came from. */
  suite: number;
  repeated?: true;
}

const only = (entry: Entry, outcome: Outcome): boolean =>
  entry.attempts.length === 1 && entry.attempts[0].outcome === outcome;

/**
 * Design 3.5: the entries of one report that share an id and are nevertheless one test. Null when the
 * dialect has no such rule for them, which leaves the id ambiguous.
 */
export function mergeRepeated(dialect: Dialect, entries: Entry[]): Entry | null {
  // pytest writes one test twice when it fails and its cleanup fails too.
  if (dialect === 'pytest' && entries.length === 2) {
    const failure = entries.find((e) => only(e, 'failed'));
    if (failure && entries.some((e) => only(e, 'error'))) return failure;
  }
  // gotestsum writes one entry per execution. Names are unique within a Go package.
  const [first] = entries;
  if (dialect === 'gotestsum' && first && entries.every((e) => e.suite === first.suite)) {
    const [head, ...rest] = entries.flatMap((e) => e.attempts);
    const count = (outcome: Outcome) => entries.filter((e) => e.reported === outcome).length;
    const failed = count('failed');
    const reported = failed > 0 ? 'failed' : count('passed') > 0 ? 'passed' : 'skipped';
    const merged: Entry = { ...first, attempts: [head as Attempt, ...rest], reported };
    // gotestsum stops re-running a test after its first pass, so two passes mean `-count`.
    return failed > 0 && count('passed') >= 2 ? { ...merged, repeated: true } : merged;
  }
  return null;
}
