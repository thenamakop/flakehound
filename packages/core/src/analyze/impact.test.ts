import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import type { History } from '../history/format.js';
import type { Row, RunRecord, StoredAttempt } from '../history/record.js';
import { listName } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { compareImpact, impact, type Scored } from './impact.js';
import type { Status } from './status.js';

const DAY = 86_400_000;
const LIST = ['A', 'B', 'C', 'D', 'E', 'F', 'R', 'G'].map((name) =>
  JSON.stringify(['s', 'c', name]),
);
const at = (name: string) => LIST.findIndex((id) => id.includes(`"${name}"`));
const ID = (name: string) => LIST[at(name)] as string;

const failed = (durationMs: number | null = 1000): StoredAttempt => ({
  outcome: 'failed',
  fingerprint: 'f',
  durationMs,
});
const passed = (durationMs: number | null = 1000): StoredAttempt => ({
  outcome: 'passed',
  fingerprint: null,
  durationMs,
});

/** A row of one test: it failed, or it failed and passed on a retry. */
const red = (name: string): Row => ({
  test: at(name),
  kind: 'attempts',
  attempts: [failed()],
  reported: 'failed',
});
const absorbed = (name: string, attempts = [failed(45_000), passed()]): Row => ({
  test: at(name),
  kind: 'attempts',
  attempts,
  reported: 'passed',
});

interface Run {
  rows?: Row[];
  changes?: Partial<RunRecord>;
}

/** The runs are spread so that the newest starts `days` after the oldest. */
function scored(
  runs: Run[],
  statuses: Record<string, Status>,
  { days = 28, environment = 'linux' } = {},
): Scored {
  const records = runs.map((run, n) => {
    const startedAt = new Date(
      Date.UTC(2026, 0, 1) + Math.round((n * days * DAY) / Math.max(1, runs.length - 1)),
    ).toISOString();
    const changes = { startedAt, jobDurationMs: 12 * 60_000, ...run.changes };
    return madeRecord(n, changes, run.rows ?? [], LIST).record;
  });
  const history: History = {
    kind: 'full',
    generation: 1,
    jobKey: madeRecord(0).record.key.jobKey,
    cutoff: null,
    oldRuns: 0,
    old: new Map(),
    lists: new Map([[listName(LIST), LIST]]),
    records,
  };
  const tests = Object.entries(statuses).map(([name, status]) => ({ id: ID(name), status }));
  return { environment, history, statuses: { tests, massFailures: [] } };
}

const flaky = (...names: string[]): Record<string, Status> =>
  Object.fromEntries(names.map((name) => [name, 'flaky']));

const clean = (count: number): Run[] => Array.from({ length: count }, () => ({}));
const times = (count: number, rows: Row[]): Run[] =>
  Array.from({ length: count }, () => ({ rows }));
const minutes = (result: ReturnType<typeof impact>, name: string) =>
  result.get(ID(name))?.minutesPerWeek;

describe('the table of design 6.3', () => {
  // 200 runs over 4 weeks, every job takes 12 minutes. R is the real failure.
  const runs: Run[] = [
    ...times(4, [red('A')]),
    ...times(6, [red('B'), red('C')]),
    ...times(2, [red('D')]),
    ...times(3, [red('D'), red('R')]),
    ...times(8, [absorbed('E')]),
    ...times(4, [absorbed('F', [failed(60_000), passed()]), red('R')]),
  ];
  const one = scored([...runs, ...clean(200 - runs.length)], {
    ...flaky('A', 'B', 'C', 'D', 'E', 'F', 'G'),
    R: 'broken',
  });
  // In the 4 runs that A lost, a second shard passed: G failed there and passed on a retry.
  const second = one.history.records.slice(0, 4).map(
    (record): RunRecord => ({
      ...record,
      recordId: `${record.recordId}-2`,
      key: { ...record.key, shard: '2' },
      tests: {
        ...(record.tests as Extract<RunRecord['tests'], { rows: Row[] }>),
        rows: [absorbed('G', [failed(60_000), passed()])],
      },
    }),
  );
  const records = [...one.history.records, ...second];
  const result = impact([{ ...one, history: { ...one.history, records } }]);

  test('each score, in CI minutes per week', () => {
    expect(['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((name) => minutes(result, name))).toEqual([
      12, 9, 9, 6, 1.5, 1, 1,
    ]);
    expect(result.has(ID('R'))).toBe(false);
  });

  test('the scores add up to the time that was really lost', () => {
    const total = [...result.values()].reduce((sum, one) => sum + (one.minutesPerWeek ?? 0), 0);
    expect(total).toBe(39.5);
  });

  test('lost runs and absorbed failures are counted', () => {
    expect(result.get(ID('A'))).toMatchObject({ lostRuns: 4, absorbed: 0, notes: [] });
    expect(result.get(ID('E'))).toMatchObject({ lostRuns: 0, absorbed: 8 });
    // A shard that passed did not run again, even though another shard lost the run.
    expect(result.get(ID('G'))).toMatchObject({ lostRuns: 0, absorbed: 4, minutesPerWeek: 1 });
  });

  test('next to a real failure the retry time counts and the job time does not', () => {
    expect(result.get(ID('F'))).toMatchObject({ minutesPerWeek: 1, lostRuns: 0, absorbed: 4 });
    expect(result.get(ID('D'))).toMatchObject({ lostRuns: 2 });
  });

  test('highest impact first, then most lost runs, then id', () => {
    expect([...result].sort(compareImpact).map(([id]) => JSON.parse(id)[2])).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
      'G',
    ]);
  });
});

describe('which runs cost nothing', () => {
  const one = (run: Run, more: Partial<Scored['statuses']> = {}) => {
    const input = scored([run], flaky('A'));
    Object.assign(input.statuses, more);
    return minutes(impact([input]), 'A');
  };

  test('a run with a run problem is not lost', () => {
    expect(one({ rows: [red('A')] })).toBe(12);
    expect(one({ rows: [red('A')], changes: { runProblems: 1 } })).toBe(0);
  });

  test('a run with an ambiguous failure is not lost', () => {
    const rows: Row[] = [red('A'), { test: at('B'), kind: 'ambiguous', outcomes: [failed()] }];
    expect(one({ rows })).toBe(0);
  });

  test('transient and unsettled mass failures cost nothing, recurring ones do', () => {
    const mass = (state: 'transient' | 'unsettled' | 'recurring') => ({
      massFailures: [{ at: 0, ran: 7, states: new Map([[ID('A'), state]]), togetherRuns: 1 }],
    });
    expect(one({ rows: [red('A')] }, mass('transient'))).toBe(0);
    expect(one({ rows: [red('A')] }, mass('unsettled'))).toBe(0);
    expect(one({ rows: [red('A')] }, mass('recurring'))).toBe(12);
  });

  test('only flaky and suspect tests have a score', () => {
    for (const status of ['broken', 'stable', 'insufficient data'] as const) {
      expect(impact([scored([{ rows: [red('A')] }], { A: status })]).size).toBe(0);
    }
    expect(minutes(impact([scored([{ rows: [red('A')] }], { A: 'suspect' })]), 'A')).toBe(12);
  });
});

describe('the inputs of design 6.4', () => {
  const lost = (changes: Partial<RunRecord>, others: Partial<RunRecord>[] = []) =>
    impact([
      scored([{ rows: [red('A')], changes }, ...others.map((o) => ({ changes: o }))], flaky('A'), {
        days: 1,
      }),
    ]).get(ID('A'));

  test('less than a week counts as one week', () => {
    expect(lost({}, [{}])?.minutesPerWeek).toBe(12);
  });

  test('a missing job duration uses the median, then the test time', () => {
    const none = { jobDurationMs: null };
    const known = [2, 4, 9].map((m) => ({ jobDurationMs: m * 60_000 }));
    expect(lost(none, known)).toMatchObject({ minutesPerWeek: 4, notes: [] });
    expect(lost({ ...none, testTimeMs: 90_000 }, [none])).toMatchObject({
      minutesPerWeek: 1.5,
      notes: ['test time, not job time'],
    });
  });

  test('without any times the cost is unknown, and the test is ranked last', () => {
    const none = { jobDurationMs: null, testTimeMs: null };
    expect(lost(none)).toMatchObject({ minutesPerWeek: null, lostRuns: 1 });
    const both = impact([
      scored([{ rows: [red('A')], changes: none }], flaky('A')),
      scored([{ rows: [absorbed('B')] }], flaky('B')),
    ]);
    expect([...both].sort(compareImpact).map(([id]) => id)).toEqual([ID('B'), ID('A')]);
  });

  test('retry times that the report does not write are estimated', () => {
    const rows = [absorbed('A', [failed(null), failed(null), passed(30_000)])];
    expect(impact([scored([{ rows }], flaky('A'))]).get(ID('A'))).toMatchObject({
      minutesPerWeek: 1,
      notes: ['retry time estimated'],
    });
    const without = [absorbed('A', [failed(null), passed(null)])];
    expect(impact([scored([{ rows: without }], flaky('A'))]).get(ID('A'))).toMatchObject({
      minutesPerWeek: 0,
      absorbed: 1,
    });
  });

  test('the scores of several environments are added up', () => {
    const result = impact([
      scored([{ rows: [red('A')] }], flaky('A'), { environment: 'windows' }),
      scored([{ rows: [red('A')] }], flaky('A'), { environment: 'linux' }),
    ]);
    expect(result.get(ID('A'))).toMatchObject({
      minutesPerWeek: 24,
      lostRuns: 2,
      environments: ['linux', 'windows'],
    });
  });
});

test('the scores always add up to the minutes lost', async () => {
  const run = fc.record({
    red: fc.subarray(['A', 'B', 'C']),
    retried: fc.subarray(['D', 'E']),
    real: fc.boolean(),
    jobMinutes: fc.integer({ min: 1, max: 60 }),
  });
  await fc.assert(
    fc.property(fc.array(run, { minLength: 1, maxLength: 20 }), (runs) => {
      const input = scored(
        runs.map((r) => ({
          rows: [
            ...r.red.map(red),
            ...r.retried.map((name) => absorbed(name)),
            ...(r.real ? [red('R')] : []),
          ],
          changes: { jobDurationMs: r.jobMinutes * 60_000 },
        })),
        { ...flaky('A', 'B', 'C', 'D', 'E'), R: 'broken' },
        { days: 7 },
      );
      const lost = runs.reduce(
        (sum, r) =>
          sum + (r.red.length > 0 && !r.real ? r.jobMinutes : 0) + r.retried.length * 0.75,
        0,
      );
      // A retry inside a lost run is part of the job time.
      const inside = runs.reduce(
        (sum, r) => sum + (r.red.length > 0 && !r.real ? r.retried.length * 0.75 : 0),
        0,
      );
      const total = [...impact([input]).values()].reduce((s, o) => s + (o.minutesPerWeek ?? 0), 0);
      expect(total).toBeCloseTo(lost - inside, 6);
    }),
  );
});

describe('the shards of one run are one run (design 2.1 and 6.2)', () => {
  const shards = (second: Row[]): Scored => {
    const one = scored([{ rows: [red('A')] }, { rows: second }], { ...flaky('A'), R: 'broken' });
    const [first, other] = one.history.records as [RunRecord, RunRecord];
    const records = [first, { ...other, key: { ...first.key, shard: '2' } }];
    return { ...one, history: { ...one.history, records } };
  };

  test('a real failure in one shard means that no shard lost the run', () => {
    expect(impact([shards([red('R')])]).get(ID('A'))).toMatchObject({
      lostRuns: 0,
      minutesPerWeek: 0,
    });
  });

  test('an outage in one shard still says that something else failed there', () => {
    const one = shards([red('R')]);
    const [, other] = one.history.records;
    const states = new Map([[ID('R'), 'unsettled' as const]]);
    const massFailures = [{ at: 1, ran: 1, states, togetherRuns: 1 }];
    expect(other?.key.shard).toBe('2');
    const result = impact([{ ...one, statuses: { ...one.statuses, massFailures } }]);
    expect(result.get(ID('A'))).toMatchObject({ lostRuns: 0, minutesPerWeek: 0 });
  });

  test('without one, the job of the failed shard is charged', () => {
    expect(impact([shards([])]).get(ID('A'))).toMatchObject({ lostRuns: 1, minutesPerWeek: 3 });
  });

  test('a shard with no results says that no run was lost', () => {
    const one = shards([]);
    const [first, other] = one.history.records as [RunRecord, RunRecord];
    const unread: RunRecord = { ...other, tests: { kind: 'none', reason: 'unreadable-report' } };
    const records = [first, unread];
    const result = impact([{ ...one, history: { ...one.history, records } }]);
    expect(result.get(ID('A'))).toMatchObject({ lostRuns: 0, minutesPerWeek: 0 });
  });
});

// `go test -count=3` repeats a test on purpose (design 3.5). Nothing was absorbed.
test.each([
  ['two passes', [passed(), passed(), failed(60_000)]],
  ['a failure after its one pass', [passed(), failed(60_000), failed(60_000)]],
])('a test repeated on purpose, with %s, is not an absorbed failure', (_case, attempts) => {
  const repeated: Row = { test: at('E'), kind: 'attempts', attempts, reported: 'failed' };
  const input = scored([{ rows: [repeated, red('R')] }, {}], { E: 'flaky', R: 'broken' });
  expect(impact([input]).get(ID('E'))).toMatchObject({ absorbed: 0, minutesPerWeek: 0 });
});
