import { describe, expect, test } from 'vitest';
import type { History } from '../history/format.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import type { Row, RunRecord, StoredAttempt } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { keyOf } from '../ingest/normalize.js';
import { DEFAULT_SETTINGS, readSettings, SettingsError } from './settings.js';
import { statuses } from './status.js';

const names = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    keyOf({ suite: 's', classname: 'c', name: `t${String(i).padStart(3, '0')}` }),
  );

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);

/** The attempts of the tests that did not simply pass: `F`, `FFF`, `FP`. */
type Failing = Record<number, string>;
const all = (tests: number[], attempts = 'F'): Failing =>
  Object.fromEntries(tests.map((t) => [t, attempts]));

interface Run {
  failing?: Failing;
  commit?: string;
  /** The re-run of this run number: the same run id and commit, attempt 2 or later. */
  rerunOf?: number;
  attempt?: number;
  shard?: string;
  changes?: Partial<RunRecord>;
}

const stored = (letter: string): StoredAttempt => ({
  outcome: letter === 'P' ? 'passed' : 'failed',
  fingerprint: letter === 'P' ? null : 'f',
  durationMs: 1,
});

const rowOf = (test: number, attempts: string): Row => ({
  test,
  kind: 'attempts',
  attempts: [...attempts].map(stored),
  reported: attempts.includes('P') ? 'passed' : 'failed',
});

function history(runs: Run[], tests = 40): History {
  const list = names(tests);
  const commits: string[] = [];
  const records = runs.map((run, n) => {
    const commit = run.commit ?? commits[run.rerunOf ?? -1] ?? `c${n}`;
    commits.push(commit);
    const rows = Object.entries(run.failing ?? {}).map(([t, a]) => rowOf(Number(t), a));
    const key = {
      ...madeRecord(0).record.key,
      runId: String(run.rerunOf ?? n),
      runAttempt: run.attempt ?? (run.rerunOf === undefined ? 1 : 2),
      shard: run.shard ?? null,
    };
    const changes: Partial<RunRecord> = {
      key,
      commit: { sha: commit, from: 'checkout' },
      ...run.changes,
    };
    return recordOnly(madeRecord(n, changes, rows, list), 1);
  });
  return mergeHistories(records as [History, ...History[]]);
}

const analyzed = (runs: Run[], tests?: number, settings = DEFAULT_SETTINGS) =>
  statuses(history(runs, tests), { settings });

/** What became of one test: its status, evidence, sample and state in each mass failure. */
function of(result: ReturnType<typeof analyzed>, test: number, tests = 40) {
  const id = names(tests)[test] as string;
  const found = result.tests.find((t) => t.id === id);
  if (!found) throw new Error('no test');
  return {
    status: found.status,
    evidence: found.evidence !== null,
    sample: `${found.passes} passed, ${found.failures} failed`,
    states: result.massFailures.flatMap((m) => m.states.get(id) ?? []),
  };
}

const passes = (n: number): Run[] => Array.from({ length: n }, () => ({}));
const outage = all(range(0, 10));

describe('which record is a mass failure', () => {
  const mass = (failing: number, tests: number) =>
    analyzed([{ failing: all(range(0, failing)) }], tests).massFailures.length;

  test('at least 5 tests and at least 20% of those that ran', () => {
    expect(mass(4, 10)).toBe(0);
    expect(mass(5, 10)).toBe(1);
    expect(mass(7, 35)).toBe(1);
    expect(mass(19, 100)).toBe(0);
    expect(mass(20, 100)).toBe(1);
  });

  test('skips do not count as tests that ran', () => {
    const rows: Row[] = [
      ...range(0, 5).map((i) => rowOf(i, 'F')),
      ...range(10, 40).map((i): Row => ({ test: i, kind: 'skipped' })),
    ];
    const one = recordOnly(madeRecord(0, {}, rows, names(40)), 1);
    const [found] = statuses(one, { settings: DEFAULT_SETTINGS }).massFailures;
    expect(found?.ran).toBe(10);
    expect(found?.states.size).toBe(5);
  });

  test('each shard is checked on its own', () => {
    const two: Run[] = [
      { failing: all(range(0, 3)), shard: '1' },
      { failing: all(range(3, 6)), shard: '2', rerunOf: 0, attempt: 1 },
    ];
    expect(analyzed(two, 10).massFailures).toEqual([]);
  });

  test('a rerun call is never a mass failure', () => {
    const local: Run = { failing: outage, changes: { source: 'local' } };
    expect(analyzed([local]).massFailures).toEqual([]);
  });

  test('the limits are settings', () => {
    const settings = readSettings({ massMinFailures: 3, massShare: 0.05 });
    const one = [{ failing: all(range(0, 3)) }];
    expect(analyzed(one, 40, settings).massFailures).toHaveLength(1);
    for (const wrong of [
      { massShare: 0 },
      { recurringRuns: 1.5 },
      { totalShare: 1 },
      { massMinFailures: 0 },
    ]) {
      expect(() => readSettings(wrong)).toThrow(SettingsError);
    }
  });
});

describe('each failed test is settled on its own', () => {
  test('runner retries fail in the outage, and the re-run passes: transient', () => {
    const result = analyzed([{ failing: all(range(0, 10), 'FFF') }, { rerunOf: 0 }]);
    expect(of(result, 0)).toEqual({
      status: 'insufficient data',
      evidence: false,
      sample: '0 passed, 0 failed',
      states: ['transient'],
    });
  });

  test('a runner retry that passes in the same record is transient too', () => {
    const result = analyzed([{ failing: all(range(0, 10), 'FP') }]);
    expect(of(result, 0)).toMatchObject({ evidence: false, states: ['transient'] });
  });

  test('the re-run fails too and a third attempt passes: still transient', () => {
    const result = analyzed([
      { failing: all(range(0, 10), 'FFF') },
      { failing: all(range(0, 10), 'FFF'), rerunOf: 0 },
      { rerunOf: 0, attempt: 3 },
    ]);
    expect(of(result, 0)).toMatchObject({ evidence: false, states: ['transient', 'transient'] });
  });

  test('a real break inside an outage fails again, and only it counts', () => {
    // Design 4.8: 100 tests, 40 fail, 39 pass on the re-run.
    const result = analyzed(
      [{ failing: all(range(0, 40), 'FFF') }, { failing: { 0: 'F' }, rerunOf: 0 }],
      100,
    );
    expect(of(result, 0, 100)).toMatchObject({
      sample: '0 passed, 1 failed',
      states: ['confirmed'],
    });
    expect(of(result, 1, 100)).toMatchObject({
      sample: '0 passed, 0 failed',
      states: ['transient'],
    });
    expect(result.massFailures).toHaveLength(1);
  });

  test('no later result yet: unsettled, which counts as neither pass nor fail', () => {
    const result = analyzed([...passes(1), { failing: outage }]);
    expect(of(result, 0)).toEqual({
      status: 'insufficient data',
      evidence: false,
      sample: '1 passed, 0 failed',
      states: ['unsettled'],
    });
  });

  test('a certificate expires: a pass, then 4 runs of the same commit fail: broken', () => {
    const broken: Run = { failing: outage, commit: 'c' };
    const result = analyzed([{ commit: 'c' }, broken, broken, broken, broken]);
    expect(of(result, 0)).toMatchObject({
      status: 'broken',
      states: ['confirmed', 'confirmed', 'confirmed', 'confirmed'],
    });
  });

  test('a commit breaks 40 tests and the next 3 commits fail too: broken', () => {
    const result = analyzed([{}, ...Array.from({ length: 4 }, () => ({ failing: outage }))]);
    expect(of(result, 0)).toMatchObject({
      status: 'broken',
      states: ['confirmed', 'confirmed', 'confirmed', 'unsettled'],
    });
  });

  test('a later failure does not confirm when the test passed in between', () => {
    const result = analyzed([{ failing: outage }, ...passes(100), { failing: { 0: 'F' } }]);
    expect(of(result, 0)).toMatchObject({
      status: 'insufficient data',
      sample: '100 passed, 1 failed',
      states: ['unsettled'],
    });
  });

  test('a re-run of an older commit does not confirm', () => {
    const result = analyzed([{}, { failing: outage }, { failing: { 0: 'F' }, rerunOf: 0 }]);
    expect(of(result, 0).states).toEqual(['unsettled']);
  });

  test('three outages with 60 passes after each leave the test stable', () => {
    const one = [{ failing: outage }, ...passes(60)];
    expect(of(analyzed([...one, ...one, ...one]), 0)).toMatchObject({ status: 'stable' });
  });

  test('only the same operating system, architecture and local changes settle a failure', () => {
    for (const changes of [
      { platform: { os: 'Windows', arch: 'X64' } },
      { platform: { os: 'Linux', arch: 'ARM64' } },
      { localChanges: { diffHash: 'd' } },
    ]) {
      const result = analyzed([{ failing: outage }, { rerunOf: 0, changes }]);
      expect(of(result, 0).states).toEqual(['unsettled']);
    }
  });

  test('a failure elsewhere does not confirm', () => {
    const changes = { platform: { os: 'Windows', arch: 'X64' } };
    const result = analyzed([{ failing: outage }, { failing: { 0: 'F' }, rerunOf: 0, changes }]);
    expect(of(result, 0).states).toEqual(['unsettled']);
  });

  test('a pass in a mass failure record can be evidence with an ordinary failure', () => {
    const result = analyzed([
      { failing: { 0: 'F' }, commit: 'c' },
      { failing: all(range(0, 10), 'FP'), rerunOf: 0 },
    ]);
    expect(of(result, 0)).toMatchObject({ status: 'flaky', states: ['transient'] });
  });
});

describe('recurring groups', () => {
  /** A run that fails the group, and its re-run that passes. */
  const together = (groups: number[][]): Run[] =>
    groups.flatMap((tests, i) => [{ failing: all(tests) }, { rerunOf: 2 * i }]);
  const times = (count: number, tests = range(0, 10)) =>
    together(Array.from({ length: count }, () => tests));

  test('the same group in 3 workflow runs is evidence', () => {
    expect(of(analyzed(times(2)), 0)).toMatchObject({ status: 'insufficient data' });
    const result = analyzed(times(3));
    expect(of(result, 0)).toMatchObject({
      status: 'flaky',
      sample: '0 passed, 3 failed',
      states: ['recurring', 'recurring', 'recurring'],
    });
    expect(result.massFailures[0]?.togetherRuns).toBe(3);
  });

  test('groups with a similarity of 0.6 are the same, and a test needs 3 of them', () => {
    const result = analyzed(together([range(0, 10), range(0, 8), range(2, 10)]));
    expect(of(result, 2).states).toEqual(['recurring', 'recurring', 'recurring']);
    expect(of(result, 0).states).toEqual(['transient', 'transient']);
  });

  test('re-runs of one workflow run count once', () => {
    const fails = (attempt: number): Run => ({ failing: outage, rerunOf: 0, attempt });
    const result = analyzed([
      { failing: outage },
      fails(2),
      fails(3),
      fails(4),
      { rerunOf: 0, attempt: 5 },
    ]);
    expect(of(result, 0).evidence).toBe(false);
    expect(result.massFailures[0]?.togetherRuns).toBe(1);
  });

  test('near-total failures never count', () => {
    const result = analyzed(times(3, range(0, 32)));
    expect(of(result, 0)).toMatchObject({ evidence: false, states: Array(3).fill('transient') });
    expect(result.massFailures[0]?.togetherRuns).toBe(3);
  });

  test('the number of runs and the near-total share are settings', () => {
    const two = readSettings({ recurringRuns: 2 });
    expect(of(analyzed(times(2), 40, two), 0).states).toEqual(['recurring', 'recurring']);
    const higher = readSettings({ totalShare: 0.9 });
    expect(of(analyzed(times(3, range(0, 32)), 40, higher), 0).evidence).toBe(true);
  });

  test('a near-total failure does not complete a group of three', () => {
    const result = analyzed(together([range(0, 30), range(0, 30), range(0, 32)]));
    expect(of(result, 0).states).toEqual(['transient', 'transient', 'transient']);
  });

  test('an unsettled failure of the group stays unsettled', () => {
    const result = analyzed([...times(3), { failing: outage }]);
    expect(of(result, 0).states).toEqual(['recurring', 'recurring', 'recurring', 'unsettled']);
  });
});

test('an outage of another group stays transient, though the test is also in a recurring one', () => {
  const group = all(range(0, 8), 'FP');
  const other = all([0, ...range(20, 30)], 'FP');
  const result = analyzed([
    { failing: group },
    { failing: group },
    { failing: group },
    {
      failing: other,
    },
  ]);
  expect(of(result, 0).states).toEqual(['recurring', 'recurring', 'recurring', 'transient']);
});

test('a mass failure that was cleared does not confirm the next one on the same commit', () => {
  const failing = all(range(0, 8));
  const result = analyzed([{ failing, commit: 'x' }, { commit: 'x' }, { failing, commit: 'x' }]);
  expect(of(result, 0).states).toEqual(['transient', 'unsettled']);
  expect(result.tests.filter((t) => t.status === 'flaky')).toEqual([]);
});

test('an earlier failure that passed on a retry does not confirm a later one', () => {
  const failing = range(0, 8);
  const result = analyzed([
    { failing: all(failing, 'FP'), commit: 'x' },
    { failing: all(failing), commit: 'x' },
  ]);
  expect(new Set(result.massFailures[1]?.states.values())).toEqual(new Set(['unsettled']));
  expect(result.tests.filter((t) => t.status === 'flaky')).toEqual([]);
});

test('a local report set, unlike a rerun iteration, can be a mass failure', () => {
  const { record } = madeRecord(0);
  const key = { ...record.key, runId: record.recordId };
  const one: Run[] = [{ failing: all(range(0, 6)), changes: { source: 'local', key } }];
  expect(analyzed(one, 10).massFailures).toHaveLength(1);
});
