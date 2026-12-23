import { describe, expect, test } from 'vitest';
import type { History } from '../history/format.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import type { Row, RunRecord, StoredAttempt } from '../history/record.js';
import { IDS, madeRecord } from '../history/testing.js';
import { DEFAULT_SETTINGS, readSettings, SettingsError } from './settings.js';
import { statuses } from './status.js';

const ID = IDS[0] as string;

interface Run {
  /** The attempts of the test: `P`, `F` or several, `S` skipped, `A` ambiguous. */
  r: string;
  commit?: string | null;
  runId?: number;
  attempt?: number;
  shard?: string;
  source?: 'local';
  changes?: Partial<RunRecord>;
  list?: string[];
  /** In place of those that `r` gives. */
  rows?: Row[];
}

const stored = (letter: string): StoredAttempt => ({
  outcome: letter === 'P' ? 'passed' : 'failed',
  fingerprint: letter === 'P' ? null : `fp-${letter}`,
  durationMs: 1,
});

function rows(r: string): Row[] {
  if (r === 'P') return [];
  if (r === 'S') return [{ test: 0, kind: 'skipped' }];
  if (r === 'A') return [{ test: 0, kind: 'ambiguous', outcomes: [stored('P'), stored('F')] }];
  const attempts = [...r].map(stored);
  return [{ test: 0, kind: 'attempts', attempts, reported: r.includes('P') ? 'passed' : 'failed' }];
}

/** One record per run, one minute apart, each on its own commit unless said otherwise. */
function history(runs: (string | Run)[]): History {
  const records = runs.map((given, n) => {
    const run = typeof given === 'string' ? { r: given } : given;
    const { commit = `c${n}`, runId = n, attempt = 1, shard = null } = run;
    const key = { ...madeRecord(0).record.key, runId: String(runId), runAttempt: attempt, shard };
    const changes: Partial<RunRecord> = {
      key,
      commit: commit === null ? null : { sha: commit, from: 'checkout' },
      source: run.source ?? 'ci',
      ...run.changes,
    };
    return recordOnly(madeRecord(n, changes, run.rows ?? rows(run.r), run.list ?? [ID]), 1);
  });
  return mergeHistories(records as [History, ...History[]]);
}

const analyzed = (input: History) => statuses(input, { settings: DEFAULT_SETTINGS });
const of = (runs: (string | Run)[]) => {
  const [first] = analyzed(history(runs)).tests;
  if (!first) throw new Error('no test');
  return first;
};
const passes = (n: number): string[] => Array.from({ length: n }, () => 'P');
/** `PPF` as three runs. */
const run = (letters: string): string[] => [...letters];
/** The re-run of run number `n`: the same run and commit, attempt 2. */
const rerunOf = (n: number, r: string, attempt = 2): Run => ({
  r,
  runId: n,
  commit: `c${n}`,
  attempt,
});

// The histories of design 4.8, then the cases ticket 16 asks for.
const retried: (string | Run)[] = [
  ...passes(60),
  { r: 'F', commit: 'same' },
  { r: 'P', commit: 'same' },
  ...passes(20),
];
const farApart = [...passes(60), 'F', ...passes(50), 'F', ...passes(40), 'F', ...passes(47)];

describe('the golden table', () => {
  test.each<[string, (string | Run)[], string]>([
    ['PPPFFPPPPP', run('PPPFFPPPPP'), 'insufficient data'],
    ['PPPPPPPFFF', run('PPPPPPPFFF'), 'broken'],
    ['FFFFFPPPPP', run('FFFFFPPPPP'), 'insufficient data'],
    ['3 single failures far apart, 47 passes since', farApart, 'suspect'],
    ['149 passes', passes(149), 'stable'],
    ['149 passes, then the last re-run fails', [...passes(149), rerunOf(148, 'F')], 'flaky'],
    [
      'on one commit a pass, then 4 runs that fail',
      ['P', 'F', 'F', 'F', 'F'].map((r) => ({ r, commit: 'same' })),
      'broken',
    ],
    ['60 passes, a failure and a pass on one commit, 20 passes', retried, 'flaky'],
    ['the same, then FFF on new commits', [...retried, 'F', 'F', 'F'], 'broken'],
    ['148 passes', passes(148), 'insufficient data'],
    ['one pass', ['P'], 'insufficient data'],
    ['one failure', ['F'], 'insufficient data'],
    ['only skips', ['S', 'S', 'S'], 'insufficient data'],
    ['alternating', run('PFPFPF'), 'suspect'],
    ['two failure streaks', run('PFPPFF'), 'insufficient data'],
    ['broken, then fixed', run('PPFFFPPP'), 'insufficient data'],
    ['failed and passed within one run', ['P', 'FP', 'P'], 'flaky'],
    [
      'F and P on an unknown commit',
      [
        { r: 'F', commit: null },
        { r: 'P', commit: null },
      ],
      'insufficient data',
    ],
  ])('%s: %s', (_case, runs, status) => {
    expect(of(runs).status).toBe(status);
  });
});

test('insufficient data comes with the number of runs still needed', () => {
  const needed = (runs: string[]) => of(runs).runsNeeded;
  expect(needed(run('PPPFFPPPPP'))).toBe(144);
  expect(needed(['F'])).toBe(149);
  expect(needed(['S'])).toBe(149);
  expect(needed(passes(148))).toBe(1);
  expect(needed(passes(150))).toBe(0);
});

test('the numbers behind a status', () => {
  expect(of(run('PFPPFFP'))).toMatchObject({
    id: ID,
    results: 7,
    passes: 4,
    failures: 3,
    streaks: 2,
    passesInARow: 1,
    failuresInARow: 0,
    evidence: null,
  });
  expect(of(retried).evidence).toEqual({
    commit: 'same',
    date: '2026-12-01T01:01:00.000Z',
    fingerprints: [{ fingerprint: 'fp-F', rules: 1 }],
    passesSince: 20,
    // Two runs, and no runner image recorded on either.
    driftChecked: false,
  });
});

test('the longest failure streak is kept, for the failure rate of design 5.3', () => {
  expect(of(run('FFFPPFPF')).longestStreak).toBe(3);
  expect(of(run('PPP')).longestStreak).toBe(0);
});

describe('drift (design 2.5)', () => {
  const image = (r: string, runnerImage: string | null): Run => ({
    r,
    commit: 'same',
    changes: { drift: { runnerImage, fingerprint: null } },
  });

  test('a pass and a failure on two images say so and are no evidence', () => {
    expect(of([image('F', '1'), image('P', '2')])).toMatchObject({
      evidence: null,
      changedWithDrift: true,
    });
    expect(of([image('F', '1'), image('P', '1')]).changedWithDrift).toBe(false);
  });

  test('the fact is left out when another pair is comparable, in either order', () => {
    const [one, two, failed] = [image('P', '1'), image('P', '2'), image('F', '1')];
    expect(of([one, two, failed]).changedWithDrift).toBe(false);
    expect(of([two, one, failed]).changedWithDrift).toBe(false);
  });

  test.each<[string, (string | Run)[], boolean]>([
    ['the same image on both sides', [image('F', '1'), image('P', '1')], true],
    ['no image on one side', [image('F', '1'), image('P', null)], false],
    ['one record with a retry', ['FP'], true],
  ])('drift checked, or not, in evidence from %s', (_case, runs, driftChecked) => {
    expect(of(runs).evidence).toMatchObject({ driftChecked });
  });
});

// A second guard behind the merge, which already refuses two job keys (design 2.5).
test.each([
  ['F', 'P'],
  ['P', 'F'],
])('%s, then %s on one commit in two jobs is no flaky evidence', (first, second) => {
  const both = history([
    { r: first, commit: 'same' },
    { r: second, commit: 'same' },
  ]);
  const lint = (record: RunRecord): RunRecord => ({
    ...record,
    key: { ...record.key, jobKey: { ...record.key.jobKey, job: 'lint' } },
  });
  const [a, b] = both.records as [RunRecord, RunRecord];
  const status = (records: RunRecord[]) => analyzed({ ...both, records }).tests[0];
  expect(status([a, b])).toMatchObject({ status: 'flaky' });
  expect(status([a, lint(b)])).toMatchObject({ status: 'insufficient data', evidence: null });
});

describe('broken (design 4.4)', () => {
  const failing = ['P', 'F', 'F', 'F'];

  test('a later pass of a re-run blocks it', () => {
    expect(of([...failing, rerunOf(3, 'P')]).status).toBe('flaky');
  });

  test('a re-run of a commit from before the break does not', () => {
    expect(of([...failing, rerunOf(0, 'P')]).status).toBe('broken');
  });

  test('a retry that passed in the last failure blocks it', () => {
    expect(of(['P', 'F', 'F', 'FP']).status).toBe('flaky');
  });

  test('a test repeated on purpose ends it', () => {
    expect(of([...failing, 'FPP']).status).toBe('flaky');
  });
});

describe('a Go test repeated on purpose (design 3.5)', () => {
  test('adds evidence and no result to the sample', () => {
    expect(of(['P', 'FPP'])).toMatchObject({ status: 'flaky', passes: 1, failures: 0 });
  });

  test('two passes and no failure are one passed result', () => {
    expect(of(['PP'])).toMatchObject({ passes: 1, failures: 0 });
  });
});

describe('the sample (design 4.1)', () => {
  test('a re-run adds nothing to it', () => {
    expect(of(['F', rerunOf(0, 'F'), rerunOf(0, 'F', 3)])).toMatchObject({ failures: 1 });
  });

  test('every iteration of a rerun call counts', () => {
    const iteration = (r: string, attempt: number): Run => ({
      r,
      source: 'local',
      runId: 7,
      attempt,
    });
    expect(of([iteration('P', 1), iteration('F', 2), iteration('P', 3)])).toMatchObject({
      status: 'flaky',
      passes: 2,
      failures: 1,
    });
  });
});

describe('evidence expires (design 4.2)', () => {
  test('after 149 passes in a row', () => {
    expect(of(['FP', ...passes(148)])).toMatchObject({ status: 'flaky', runsNeeded: 1 });
    expect(of(['FP', ...passes(149)])).toMatchObject({ status: 'stable', evidence: null });
  });

  test('a failure starts the count again', () => {
    const interrupted = ['FP', ...passes(148), 'F', ...passes(148)];
    expect(of(interrupted)).toMatchObject({ status: 'flaky', evidence: { passesSince: 148 } });
    expect(of([...interrupted, 'P']).status).toBe('stable');
  });

  // A repository without pushes: scheduled runs test one commit again and again.
  const nightly = (r: string): Run => ({ r, commit: 'idle' });
  const nights = (n: number) => passes(n).map(nightly);

  test('further passes on the failing commit let it expire', () => {
    expect(of([nightly('F'), ...nights(150)])).toMatchObject({ status: 'stable', evidence: null });
    expect(of([nightly('P'), nightly('F'), ...nights(149)])).toMatchObject({ status: 'stable' });
  });

  test('a later pass on that commit does not bring it back', () => {
    const later = [nightly('F'), nightly('P'), ...passes(149), nightly('P')];
    expect(of(later)).toMatchObject({ status: 'stable', evidence: null });
  });

  test('a failure waits for a pass that may be compared with it', () => {
    const on = (r: string, runnerImage: string): Run => ({
      r,
      commit: 'idle',
      changes: { drift: { runnerImage, fingerprint: null } },
    });
    expect(of([on('F', '1'), on('P', '2')]).status).toBe('insufficient data');
    expect(of([on('F', '1'), on('P', '2'), on('P', '1')]).status).toBe('flaky');
  });

  test('a new failure on that commit is new evidence', () => {
    expect(of([nightly('P'), nightly('F'), ...nights(149), nightly('F')]).status).toBe('flaky');
  });

  test('expired evidence does not come back with a failure', () => {
    expect(of(['FP', ...passes(149), 'F']).status).toBe('insufficient data');
  });

  test('evidence from the old counts goes on counting', () => {
    const before = (passed: number): History => ({
      ...history(passes(1)),
      kind: 'full',
      old: new Map([
        [
          ID,
          {
            passed: 200,
            failed: 1,
            firstSeen: '2026-06-01',
            evidence: {
              commit: 'old',
              date: '2026-07-01T00:00:00Z',
              fingerprint: 'fp-F',
              rules: 1,
              passes: passed,
            },
          },
        ],
      ]),
    });
    expect(analyzed(before(147)).tests[0]).toMatchObject({
      status: 'flaky',
      evidence: { commit: 'old', passesSince: 148 },
    });
    expect(analyzed(before(148)).tests[0]).toMatchObject({ evidence: null });
  });
});

describe('different environments never make a test flaky', () => {
  const on = (os: string, r: string): Run => ({
    r,
    commit: 'same',
    changes: { platform: { os, arch: 'X64' } },
  });

  test('a pass on Linux and a failure on Windows in one history', () => {
    expect(of([on('Linux', 'P'), on('Windows', 'F')]).status).toBe('insufficient data');
  });

  test('a test that is flaky only on Windows is flaky in that history alone', () => {
    expect(of([on('Windows', 'FP')]).status).toBe('flaky');
    expect(of([on('Linux', 'P'), on('Linux', 'P')]).status).toBe('insufficient data');
  });
});

describe('results that are left out (design 4.1)', () => {
  test('an ambiguous id gets no status, for the whole window', () => {
    const result = analyzed(history(['FP', 'A', 'P']));
    expect(result.tests).toEqual([]);
    expect(result.ambiguous).toEqual([ID]);
  });

  test('one id in two shards of one run is ambiguous', () => {
    const shard = (r: string, name: string): Run => ({ r, runId: 1, commit: 'c', shard: name });
    expect(analyzed(history([shard('P', 's1'), shard('F', 's2')])).ambiguous).toEqual([ID]);
  });

  test('a test skipped in one shard is not', () => {
    const shard = (r: string, name: string): Run => ({ r, runId: 1, commit: 'c', shard: name });
    expect(analyzed(history([shard('S', 's1'), shard('P', 's2')])).ambiguous).toEqual([]);
  });

  // Both of these were one test to the reader, and a false `flaky` (design 1.5).
  const shard = (r: string, runId: number, name: string, id = ID): Run => ({
    r,
    runId,
    commit: 'c',
    shard: name,
    list: [id],
  });

  test('two tests with one id, each skipped by the other shard, give no evidence', () => {
    const result = of([
      shard('P', 1, 's1'),
      shard('S', 1, 's2'),
      shard('S', 2, 's1'),
      shard('F', 2, 's2'),
    ]);
    // The results still count.
    expect(result).toMatchObject({
      status: 'insufficient data',
      evidence: null,
      passes: 1,
      failures: 1,
    });
  });

  test('nor does a retry in such a run attempt', () => {
    expect(of([shard('FP', 1, 's1'), shard('S', 1, 's2')])).toMatchObject({ evidence: null });
  });

  test('an alias whose old test still exists as skipped gives none either', () => {
    const [old, renamed] = [IDS[1] as string, ID];
    const list = [renamed, old];
    const skippedOld: Row = { test: 1, kind: 'skipped' };
    const one = (r: string): Run => ({ r, commit: 'c', list, rows: [...rows(r), skippedOld] });
    const input = history([
      one('P'),
      one('F'),
      shard('F', 9, 's1', old),
      shard('S', 9, 's2', renamed),
    ]);
    const result = statuses(input, {
      settings: DEFAULT_SETTINGS,
      aliases: [{ from: JSON.parse(old), to: JSON.parse(renamed) }],
    });
    expect(result.ambiguous).toEqual([]);
    expect(result.tests).toEqual([
      expect.objectContaining({ id: renamed, evidence: null, passes: 1, failures: 2 }),
    ]);
  });

  test('colliding records stop every comparison and add to no status', () => {
    const twice: Run = { r: 'F', runId: 50, commit: 'c' };
    const result = analyzed(history(['FP', ...passes(150), twice, { ...twice, r: 'P' }]));
    expect(result.collisions).toHaveLength(1);
    expect(result.tests).toEqual([
      expect.objectContaining({
        status: 'insufficient data',
        passes: 0,
        failures: 0,
        evidence: null,
        // The failures are still there to show (design 2.6).
        failedResults: 2,
      }),
    ]);
  });
});

describe('aliases (design 1.7)', () => {
  const old = JSON.stringify(['cart', 'cart.test.ts', 'add']);
  const aliases = [
    { from: JSON.parse(old), to: JSON.parse(ID) as [string, string, string] },
  ] as const;
  const renamed = (runs: (string | Run)[]) =>
    statuses(history(runs), { settings: DEFAULT_SETTINGS, aliases });

  test('join the results of the old name to the new one', () => {
    const result = renamed([{ r: 'F', list: [old] }, 'F', 'F']);
    expect(result.tests).toEqual([expect.objectContaining({ id: ID, status: 'broken' })]);
  });

  test('both names in one run are ambiguous', () => {
    const shard = (list: string[], name: string): Run => ({ r: 'P', runId: 1, shard: name, list });
    expect(renamed([shard([old], 's1'), shard([ID], 's2')]).ambiguous).toEqual([ID]);
  });
});

describe('the settings', () => {
  test('change when a test is broken or suspect', () => {
    const settings = readSettings({ brokenAfter: 1, suspectStreaks: 1 });
    const status = (runs: string[]) => statuses(history(runs), { settings }).tests[0]?.status;
    expect(status(['F'])).toBe('broken');
    expect(status(['F', 'P'])).toBe('suspect');
  });

  test.each([
    ['brokenAfter', 0],
    ['suspectStreaks', 1.5],
  ])('%s = %f is rejected', (name, value) => {
    expect(() => readSettings({ [name]: value })).toThrow(SettingsError);
    expect(() => readSettings({ [name]: value })).toThrow(name);
  });
});
