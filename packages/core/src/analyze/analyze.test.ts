import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, test } from 'vitest';
import type { History } from '../history/format.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import type { NewRecord, Row, RunRecord, StoredAttempt } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { keyOf } from '../ingest/normalize.js';
import { type AnalyzeOptions, analyze } from './analyze.js';

const schema = JSON.parse(
  readFileSync(new URL('../report/schema.json', import.meta.url), 'utf8'),
) as object;
const valid = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(schema);

const id = (name: string) => keyOf({ suite: 's', classname: 'c', name });
const LIST = Array.from({ length: 10 }, (_, i) => id(`t${i}`));
const T = (i: number) => LIST[i] as string;

interface Run {
  /** Tests by position: `F` fails, `FP` fails and passes a retry, `S` is skipped. */
  rows?: Record<number, 'F' | 'FP' | 'S' | 'A'>;
  runId?: string;
  attempt?: number;
  commit?: string;
  list?: string[];
  changes?: Partial<RunRecord>;
}

const stored = (letter: string): StoredAttempt => ({
  outcome: letter === 'P' ? 'passed' : 'failed',
  fingerprint: letter === 'P' ? null : 'f',
  durationMs: 1000,
});

function made(n: number, run: Run = {}): NewRecord {
  const rows: Row[] = Object.entries(run.rows ?? {}).map(([test, what]): Row => {
    if (what === 'S') return { test: Number(test), kind: 'skipped' };
    if (what === 'A') {
      return { test: Number(test), kind: 'ambiguous', outcomes: [stored('F'), stored('P')] };
    }
    return {
      test: Number(test),
      kind: 'attempts',
      attempts: [...what].map(stored),
      reported: what === 'F' ? 'failed' : 'passed',
    };
  });
  const base = madeRecord(n).record.key;
  return madeRecord(
    n,
    {
      key: { ...base, runId: run.runId ?? base.runId, runAttempt: run.attempt ?? 1 },
      commit: { sha: run.commit ?? `c${n}`, from: 'checkout' },
      jobDurationMs: 60_000,
      ...run.changes,
    },
    rows,
    run.list ?? LIST,
  );
}

const history = (runs: Run[]): History =>
  mergeHistories(runs.map((run, n) => recordOnly(made(n, run), 1)) as [History, ...History[]]);
const passes = (n: number): Run[] => Array.from({ length: n }, () => ({}));

const report = (h: History, options: AnalyzeOptions = {}) => {
  const result = analyze(h, options);
  expect(valid(JSON.parse(JSON.stringify(result))), JSON.stringify(valid.errors)).toBe(true);
  return result;
};
const row = (result: ReturnType<typeof analyze>, i: number) =>
  result.tests.find((t) => t.id === T(i));

/** 0 flaky, 1 broken, 2 and 3 suspect and failing together, 4 one failure, 5 skipped. */
const busy = (): History => {
  const apart: Run[] = [1, 2, 3].flatMap((): Run[] => [{ rows: { 2: 'F', 3: 'F' } }, {}]);
  const runs: Run[] = [
    { rows: { 0: 'FP' } },
    { rows: { 4: 'F' } },
    ...apart,
    { rows: { 1: 'F' } },
    { rows: { 1: 'F' } },
    { rows: { 1: 'F' } },
  ];
  return history(runs.map((run): Run => ({ ...run, rows: { ...run.rows, 5: 'S' } })));
};

describe('which tests are listed (design 4.4)', () => {
  test('failures give a row, passes and skips are counted', () => {
    const result = report(busy());
    expect(result.tests.map((t) => [t.id, t.status]).sort()).toEqual([
      [T(0), 'flaky'],
      [T(1), 'broken'],
      [T(2), 'suspect'],
      [T(3), 'suspect'],
      [T(4), 'insufficient data'],
    ]);
    expect(result.counts).toMatchObject({
      tests: 10,
      noFailureSeen: 4,
      noFailureSeenStable: 0,
      onlySkipped: 1,
      onlyInMassFailures: 0,
      byStatus: { flaky: 1, broken: 1, suspect: 2, 'insufficient data': 6, stable: 0 },
    });
  });

  test('a test that only failed in an outage is not listed', () => {
    const all = { 0: 'F', 1: 'F', 2: 'F', 3: 'F', 4: 'F' } as const;
    const result = report(
      history([
        ...passes(2),
        { rows: all, runId: 'x', commit: 'x' },
        {
          runId: 'x',
          commit: 'x',
          attempt: 2,
        },
      ]),
    );
    expect(result.tests).toEqual([]);
    expect(result.counts.onlyInMassFailures).toBe(5);
    expect(result.massFailures).toEqual([
      expect.objectContaining({
        runId: 'x',
        failed: 5,
        ran: 10,
        states: { transient: 5, confirmed: 0, unsettled: 0, recurring: 0 },
      }),
    ]);
  });
});

test('a stable test has no row, even after a failure', () => {
  const h = history([{ rows: { 0: 'F' } }, ...passes(5)]);
  const result = report(h, { settings: { failureRate: 0.5 } });
  expect(result.tests).toEqual([]);
  expect(result.counts).toMatchObject({ noFailureSeenStable: 9, byStatus: { stable: 10 } });
});

test('an outage in the current run is shown', () => {
  const all = { 0: 'F', 1: 'F', 2: 'F', 3: 'F', 4: 'F' } as const;
  const current = [made(20, { rows: all })];
  expect(report(history(passes(2)), { current }).massFailures).toEqual([
    expect.objectContaining({ runId: '1020', failed: 5 }),
  ]);
});

test('rows are ordered by impact, then lost runs, then id (design 6.4)', () => {
  const result = report(busy());
  // Each lost run costs a minute: 2 and 3 share theirs. 0 costs its retry, one second.
  expect(result.tests.map((t) => t.id)).toEqual([T(2), T(3), T(0), T(1), T(4)]);
  expect(row(result, 2)?.impact).toMatchObject({ minutesPerWeek: 1.5, lostRuns: 3 });
  expect(row(result, 1)?.impact).toBeNull();
  expect(result.clusters).toEqual([
    expect.objectContaining({ tests: [T(2), T(3)], runs: 3, minutesPerWeek: 3 }),
  ]);
});

test('the current run gets verdicts, and its failures are grouped', () => {
  // 8 passed on a retry: it is judged, but it did not fail, so it is in no group.
  const current = [made(20, { rows: { 1: 'F', 6: 'F', 7: 'F', 8: 'FP' } })];
  const result = report(busy(), { current, branch: 'master', pullRequest: true });
  expect(result.failures.map((f) => [f.id, f.verdict])).toEqual([
    [T(1), 'already-failing'],
    [T(6), 'new'],
    [T(7), 'new'],
    [T(8), 'flaky-on-this-commit'],
  ]);
  expect(result.failureGroups).toEqual([{ fingerprint: 'f', tests: [T(1), T(6), T(7)] }]);
  // The current run is no part of the statuses.
  expect(row(result, 6)).toBeUndefined();
});

test('run problems and ambiguous tests get no verdict (design 4.7)', () => {
  const current = [
    made(20, { rows: { 8: 'A' }, changes: { runProblems: 2 } }),
    made(21, { changes: { tests: { kind: 'none', reason: 'unreadable-report' } } }),
  ];
  const result = report(busy(), { current });
  expect(result.failures).toEqual([]);
  expect(result.unjudged).toEqual([{ id: T(8), reason: 'ambiguous', results: 2 }]);
  expect(result.ambiguous).toEqual([T(8)]);
  expect(result.runProblems).toEqual([
    expect.objectContaining({ runId: '1020', count: 2, noResults: null }),
    expect.objectContaining({ runId: '1021', count: 0, noResults: 'unreadable-report' }),
  ]);
});

test('entries that are not tests are counted for the current run', () => {
  const current = [{ ...made(20), notTests: 1 }, { ...made(21), notTests: 2 }, made(22)];
  expect(report(busy(), { current }).counts.notTests).toBe(3);
  expect(report(busy()).counts.notTests).toBe(0);
});

// Design 1.5: an ambiguous id gets no status. Ambiguity in the current run counts too.
test('a test that is ambiguous now has no status and no other label', () => {
  const current = [made(20, { rows: { 0: 'A', 6: 'A' } })];
  const result = report(busy(), { current });
  expect(row(result, 0)).toBeUndefined();
  expect(result.ambiguous).toEqual([T(0), T(6)].sort());
  expect(result.counts).toMatchObject({ tests: 8, byStatus: { flaky: 0 } });

  const windows = history([1, 2, 3].map(() => ({ rows: { 6: 'F' } as const })));
  const jobKey = { ...windows.jobKey, environment: 'windows' };
  const records = windows.records.map((r) => ({ ...r, key: { ...r.key, jobKey } }));
  const others = [{ ...windows, jobKey, records }];
  expect(report(history(passes(3)), { current, others }).environments).toEqual([]);
});

test('old counts of both ids of a renamed test are added up', () => {
  const counts = { passed: 3, failed: 1, firstSeen: '2026-05-01', evidence: null };
  const before = id('before');
  const h: History = {
    ...history([{ rows: { 0: 'FP' } }]),
    kind: 'full',
    old: new Map([
      [T(0), counts],
      [before, { ...counts, firstSeen: '2026-04-01' }],
    ]),
  };
  const aliases = [{ from: JSON.parse(before), to: JSON.parse(T(0)) }];
  expect(row(report(h, { aliases }), 0)?.older).toEqual({
    passed: 6,
    failed: 2,
    since: '2026-04-01',
  });
});

test('another environment adds its cost and its message', () => {
  const windows = history([1, 2, 3].map(() => ({ rows: { 6: 'F' } as const })));
  const other: History = {
    ...windows,
    jobKey: { ...windows.jobKey, environment: 'windows' },
    records: windows.records.map((r) => ({
      ...r,
      key: { ...r.key, jobKey: { ...r.key.jobKey, environment: 'windows' } },
    })),
  };
  // A flaky test costs what it costs in every environment.
  const flaky = history([{ rows: { 0: 'FP' } }, ...passes(2)]);
  const elsewhere = { ...flaky, jobKey: other.jobKey };
  expect(row(report(flaky, { others: [elsewhere] }), 0)?.impact).toMatchObject({
    absorbed: 2,
    environments: [flaky.jobKey.environment, 'windows'].sort(),
  });

  const result = report(history(passes(3)), { others: [other] });
  // It passes here, so it has no row, and the message is still there.
  expect(row(result, 6)).toBeUndefined();
  expect(result.environments).toEqual([
    { id: T(6), environment: 'windows', text: expect.stringContaining('3 of 3') },
  ]);
});

test('the same input gives the same bytes', () => {
  const current = [made(20, { rows: { 1: 'F', 6: 'F', 7: 'F' } })];
  const hash = (h: History) =>
    createHash('sha256')
      .update(JSON.stringify(analyze(h, { current })))
      .digest('hex');
  const h = busy();
  expect(hash({ ...h, records: [...h.records].reverse() })).toBe(hash(h));
});

test('a history without records gives an empty report', () => {
  const h = { ...history(passes(1)), records: [], lists: new Map<string, string[]>() };
  expect(report(h).window).toEqual({ records: 0, runs: 0, oldRuns: 0, from: null, to: null });
});

test('the schema rejects what the report may not hold', () => {
  const good = JSON.parse(JSON.stringify(analyze(busy())));
  expect(valid({ ...good, message: 'x' })).toBe(false);
  expect(valid({ ...good, schemaVersion: 2 })).toBe(false);
  expect(valid({ ...good, tests: [{ ...good.tests[0], message: 'x' }] })).toBe(false);
});

test('the order of the current records changes nothing', () => {
  const failing = (attempt: number, print: string): NewRecord => {
    const one = made(20, { rows: { 6: 'F', 7: 'F' }, attempt });
    const { tests } = one.record;
    if (tests.kind === 'none') throw new Error('no rows');
    const rows = tests.rows.map((r) =>
      r.kind === 'attempts'
        ? { ...r, attempts: [{ ...stored('F'), fingerprint: r.test === 6 ? 'g' : print }] }
        : r,
    );
    const recordId = `${one.record.recordId}-${attempt}`;
    return { ...one, record: { ...one.record, recordId, tests: { ...tests, rows } } };
  };
  const current = [failing(1, 'h'), failing(2, 'g')];
  const one = analyze(busy(), { current });
  expect(analyze(busy(), { current: [...current].reverse() })).toEqual(one);
  // The latest attempt says what the failure looks like now.
  expect(one.failureGroups).toEqual([{ fingerprint: 'g', tests: [T(6), T(7)] }]);
});

test('clustering only the most costly tests is said in the report', () => {
  const result = report(busy(), { settings: { clusterPairs: 1 } });
  expect(result.clusters).toEqual([]);
  expect(result.warnings).toEqual(['clustered 1 of 3 flaky tests']);
});

test('a current run that collides adds to no status (design 2.6)', () => {
  const past = history([{ rows: { 0: 'F' }, commit: 'x' }, { commit: 'x' }]);
  expect(row(report(past), 0)?.status).toBe('flaky');
  const twice = [20, 21].map((n) => made(n, { rows: { 0: 'F' }, runId: 'now' }));
  const result = report(past, { current: twice });
  expect(result.warnings).toHaveLength(1);
  expect(row(result, 0)).toMatchObject({ status: 'insufficient data', evidence: null });
});

test('a record given twice is one record (design 2.6)', () => {
  const one = made(20, { rows: { 6: 'F' }, changes: { runProblems: 1 } });
  expect(report(busy(), { current: [one, one] })).toEqual(report(busy(), { current: [one] }));
});

test('colliding records are not ambiguous because an alias exists (design 1.5)', () => {
  const h = history([{ runId: 'twice' }, { runId: 'twice', rows: { 0: 'F' } }]);
  const aliases = [{ from: ['x', 'x', 'old'], to: ['x', 'x', 'new'] }] as const;
  const result = report(h, {
    aliases: aliases.map(({ from, to }) => ({ from: [...from], to: [...to] })),
  });
  expect(result.warnings).toHaveLength(1);
  expect(result.ambiguous).toEqual([]);
});

test('one run attempt gets one warning, from history and current together', () => {
  const [a, b, c] = [20, 21, 22].map((n) => made(n, { runId: 'now' }));
  const past = mergeHistories([recordOnly(a as NewRecord, 1), recordOnly(b as NewRecord, 1)]);
  const current = [a, b, c] as NewRecord[];
  expect(report(past, { current }).warnings).toEqual([expect.stringMatching(/^3 result sets/)]);
});

test('which of two differing copies counts does not depend on their order', () => {
  const one = made(20, { rows: { 6: 'F' } });
  const other = made(20, { rows: { 7: 'F' } });
  expect(report(busy(), { current: [one, other] })).toEqual(
    report(busy(), { current: [other, one] }),
  );
});

test('clusters with the same minutes go by their lost runs (design 6.4)', () => {
  const together = (a: number, b: number, times: number, jobDurationMs: number): Run[] =>
    Array.from({ length: times }, (): Run[] => [
      { rows: { [a]: 'F', [b]: 'F' }, changes: { jobDurationMs } },
      {},
    ]).flat();
  // Three lost runs of 80 s cost what four of 60 s cost.
  const result = report(history([...together(5, 6, 3, 80_000), ...together(7, 8, 4, 60_000)]));
  const [first, second] = result.clusters;
  expect(first?.minutesPerWeek).toBe(second?.minutesPerWeek);
  expect([first?.tests, second?.tests]).toEqual([
    [T(7), T(8)],
    [T(5), T(6)],
  ]);
});

test('a collision here leaves the other environments comparable (design 2.6)', () => {
  const elsewhere = (environment: string, runs: Run[]): History => {
    const made = history(runs);
    const jobKey = { ...made.jobKey, environment };
    const records = made.records.map((r) => ({ ...r, key: { ...r.key, jobKey } }));
    return { ...made, jobKey, records };
  };
  const failing = [1, 2, 3].map(() => ({ rows: { 6: 'F' } as const }));
  const others = [elsewhere('windows', failing), elsewhere('macos', passes(3))];
  const current = [20, 21].map((n) => made(n, { runId: 'now' }));
  const [windows] = others as [History, History];
  // This environment is not compared, so one other one has nothing to differ from.
  expect(report(history(passes(3)), { current, others: [windows] }).environments).toEqual([]);
  const result = report(history(passes(3)), { current, others });
  expect(result.warnings).toHaveLength(1);
  expect(result.environments).toEqual([
    { id: T(6), environment: 'windows', text: expect.stringContaining('3 of 3') },
  ]);
});

test('a collision in one run hides no ambiguity in another (design 1.5)', () => {
  const shard = (n: number, name: string): Run => ({
    list: [T(0)],
    changes: { key: { ...madeRecord(n).record.key, runId: 'sharded', shard: name } },
  });
  const collides = [{ runId: 'twice' }, { runId: 'twice' }];
  const result = report(history([...collides, shard(2, 'a'), shard(3, 'b')]));
  expect(result.warnings).toHaveLength(1);
  expect(result.ambiguous).toEqual([T(0)]);
});

describe('the timeline', () => {
  const columns = (h: History) => report(h).runs;

  test('a character for each run attempt, oldest first', () => {
    const h = history([
      { rows: { 0: 'F' } },
      {},
      { rows: { 0: 'FP' } },
      { rows: { 0: 'S' } },
      { rows: { 0: 'F' }, commit: 'c9' },
    ]);
    expect(row(report(h), 0)?.timeline).toBe('fpb.f');
    expect(columns(h).map((r) => [r.runId, r.runAttempt, r.commit])).toEqual([
      ['1000', 1, 'c0'],
      ['1001', 1, 'c1'],
      ['1002', 1, 'c2'],
      ['1003', 1, 'c3'],
      ['1004', 1, 'c9'],
    ]);
    expect(columns(h)[0]?.startedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  test('the shards of one run attempt share a column, another attempt has its own', () => {
    const shard = (n: number, name: string, run: Run) => {
      const one = made(n, run);
      return { ...one, record: { ...one.record, key: { ...one.record.key, shard: name } } };
    };
    const h = mergeHistories([
      recordOnly(shard(0, 'a', { rows: { 0: 'F' }, runId: '7', list: [T(0)] }), 1),
      recordOnly(shard(1, 'b', { runId: '7', list: [T(1)] }), 1),
      recordOnly(shard(2, 'a', { runId: '7', attempt: 2, list: [T(0)] }), 1),
    ]);
    expect(row(report(h), 0)?.timeline).toBe('fp');
    expect(columns(h).map((r) => r.runAttempt)).toEqual([1, 2]);
  });

  test('a run that was not read is a gap', () => {
    const h = history([
      { rows: { 0: 'F' } },
      { changes: { tests: { kind: 'none', reason: 'no-report' } } },
    ]);
    expect(row(report(h), 0)?.timeline).toBe('f.');
  });

  test('a failure in a mass failure that does not count is marked apart', () => {
    const together: Run = { rows: Object.fromEntries([0, 1, 2, 3, 4].map((i) => [i, 'F'])) };
    const h = history([{ rows: { 0: 'F' } }, { ...together, commit: 'm' }, { commit: 'm' }]);
    expect(row(report(h), 0)?.timeline).toBe('fxp');
  });

  test('every listed test shows a failure', () => {
    const listed = report(busy()).tests;
    expect(listed.length).toBeGreaterThan(0);
    for (const test of listed) expect(test.timeline).toMatch(/[fbx]/);
  });

  test('the order of the records changes nothing', () => {
    const h = history([{ rows: { 0: 'F' } }, {}, { rows: { 0: 'F' } }]);
    expect(report({ ...h, records: [...h.records].reverse() }).runs).toEqual(report(h).runs);
  });
});
