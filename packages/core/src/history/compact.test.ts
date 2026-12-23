import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS, readSettings, type Settings } from '../analyze/settings.js';
import { statuses } from '../analyze/status.js';
import { keyOf } from '../ingest/normalize.js';
import { compactHistory } from './compact.js';
import { type History, readHistory } from './format.js';
import { mergeHistories, recordOnly } from './merge.js';
import type { Row, RunRecord, StoredAttempt } from './record.js';
import { madeRecord } from './testing.js';

const id = (name: string) => keyOf({ suite: 's', classname: 'c', name });
const LIST = ['a', 'b', 'c', 'd', 'e', 'f'].map(id);
const A = id('a');

/** A window of 3 runs, and 5 passes end evidence. `readSettings` would widen such a window. */
const SMALL: Settings = { ...DEFAULT_SETTINGS, windowRuns: 3, failureRate: 0.5, historyMinRuns: 1 };

interface Run {
  /** The attempts of the first test: `P`, `F`, `FP`. */
  r?: string;
  /** Tests that fail, by position. */
  failing?: number[];
  runId?: string;
  attempt?: number;
  commit?: string;
  list?: string[];
}

const stored = (letter: string): StoredAttempt => ({
  outcome: letter === 'P' ? 'passed' : 'failed',
  fingerprint: letter === 'P' ? null : 'f',
  durationMs: 1,
});

function record(n: number, run: Run): History {
  const attemptsOf: [number, string][] = [
    ...(run.r && run.r !== 'P' ? [[0, run.r] as [number, string]] : []),
    ...(run.failing ?? []).map((t): [number, string] => [t, 'F']),
  ];
  const rows: Row[] = attemptsOf.map(([test, attempts]) => ({
    test,
    kind: 'attempts',
    attempts: [...attempts].map(stored),
    reported: attempts.includes('P') ? 'passed' : 'failed',
  }));
  const made = madeRecord(n).record.key;
  const key = { ...made, runId: run.runId ?? made.runId, runAttempt: run.attempt ?? 1 };
  const changes: Partial<RunRecord> = {
    key,
    commit: { sha: run.commit ?? `c${n}`, from: 'checkout' },
  };
  return recordOnly(madeRecord(n, changes, rows, run.list ?? LIST), 1);
}

const history = (runs: (Run | string)[]): History =>
  mergeHistories(
    runs.map((r, n) => record(n, typeof r === 'string' ? { r } : r)) as [History, ...History[]],
  );

const compact = (input: History, settings: Settings = SMALL) => compactHistory(input, { settings });
const counts = (h: History, test = A) => h.old.get(test);
const status = (h: History, settings: Settings = SMALL) =>
  statuses(h, { settings }).tests.find((t) => t.id === A);
const runIds = (h: History) => new Set(h.records.map((r) => r.key.runId)).size;
const passes = (n: number): string[] => Array.from({ length: n }, () => 'P');

describe('the raw window of design 8.5', () => {
  test('the newest 200 runs stay as records by default', () => {
    const { history: h, runs } = compact(history(passes(205)), DEFAULT_SETTINGS);
    expect([h.records.length, h.oldRuns, runs]).toEqual([200, 5, 200]);
    expect(counts(h)).toEqual({ passed: 5, failed: 0, firstSeen: '2026-12-01', evidence: null });
    expect(h.cutoff?.runId).toBe('1004');
  });

  test('attempts and shards of one run count as one', () => {
    const again = (attempt: number): Run => ({ r: 'P', runId: 'x', commit: 'x', attempt });
    const { history: h } = compact(history(['P', 'P', again(1), again(2), again(3), 'P', 'P']));
    expect([h.records.length, runIds(h), h.oldRuns]).toEqual([5, 3, 2]);
  });

  test('a run with records on both sides of the cutoff is not an old run yet', () => {
    const again = (attempt: number): Run => ({ r: 'P', runId: 'x', commit: 'x', attempt });
    const { history: h } = compact(history([again(1), 'P', 'P', 'P', again(2)]));
    expect([h.records.length, runIds(h), h.oldRuns]).toEqual([3, 3, 1]);
  });

  test('the old counts grow and the cutoff never moves back', () => {
    const first = compact(history(passes(5))).history;
    const late = record(0, { r: 'F', runId: 'late' });
    const second = compact(mergeHistories([first, late, record(5, {})])).history;
    expect([second.oldRuns, counts(second)?.passed, counts(second)?.failed]).toEqual([3, 3, 0]);
    expect(second.cutoff?.runId).toBe('1002');
    const stale: History = { ...second, records: [...second.records, ...late.records] };
    expect(compact(stale).history).toEqual(compact(second).history);
  });

  test('what is written can be read again', () => {
    const { history: h, content } = compact(history(['FP', ...passes(4)]));
    expect(readHistory(content as string)).toEqual({ history: h });
  });
});

describe('settle first, then compact', () => {
  test('evidence of a moved record is stored', () => {
    const { history: h } = compact(history(['P', 'FP', ...passes(3)]));
    expect(counts(h)).toMatchObject({
      passed: 1,
      failed: 1,
      evidence: { commit: 'c1', fingerprint: 'f', rules: 1, passes: 0 },
    });
  });

  test('a pair on both sides of the cutoff is found before the records move', () => {
    const fail: Run = { r: 'F', runId: 'x', commit: 'x' };
    const pass: Run = { r: 'P', runId: 'x', commit: 'x', attempt: 2 };
    const two = { ...DEFAULT_SETTINGS, windowRuns: 2 };
    const { history: h } = compact(history([fail, 'P', 'P', pass]), two);
    expect(h.records).toHaveLength(2);
    expect(counts(h)?.evidence).toMatchObject({ commit: 'x', passes: 0 });
    // The pass in between is older than the evidence, so it does not count against it.
    expect(status(h)).toMatchObject({ status: 'flaky', evidence: { passesSince: 0 } });
  });

  test('transient mass failures count as neither', () => {
    const outage = (attempt: number, failing: number[]): Run => ({
      failing,
      runId: 'x',
      commit: 'x',
      attempt,
    });
    const { history: h } = compact(
      history([outage(1, [0, 1, 2, 3, 4]), outage(2, []), ...passes(3)]),
    );
    expect(counts(h)).toMatchObject({ passed: 0, failed: 0, evidence: null });
  });

  test('evidence expires after the right number of passes across both parts', () => {
    // 5 passes are needed. The failure is old, and the passes are partly old.
    for (const [after, expires] of [
      [4, false],
      [5, true],
    ] as const) {
      const full = history(['FP', ...passes(after)]);
      const h = compact(full).history;
      expect(h.records).toHaveLength(3);
      expect(status(h)?.evidence === null).toBe(expires);
      expect(status(full)?.evidence === null).toBe(expires);
    }
  });
});

test('the window grows to the runs that a stable claim needs (design 5.2)', () => {
  expect(readSettings({ failureRate: 0.01 }).windowRuns).toBe(299);
  expect(readSettings({ windowRuns: 500 }).windowRuns).toBe(500);
});

describe('tests that are gone', () => {
  const Z = id('z');
  const renamed = [...LIST.filter((test) => test !== A), Z].sort();
  const later = (n: number) => Array.from({ length: n }, (): Run => ({ list: renamed }));

  test('a test on no list in the raw window is removed with its counts', () => {
    const { history: h } = compact(history(['FP', ...later(4)]));
    expect(h.old.has(A)).toBe(false);
    expect(h.old.has(id('b'))).toBe(true);
  });

  test('an old id keeps its own counts while its alias target is on a list', () => {
    const aliases = [{ from: JSON.parse(A), to: JSON.parse(Z) }];
    const first = compact(history(['FP', ...passes(3)])).history;
    expect(first.old.has(A)).toBe(true);
    const next = mergeHistories([first, ...later(3).map((run, i) => record(4 + i, run))]);
    const { history: h } = compactHistory(next, { settings: SMALL, aliases });
    // Design 1.7: what was counted under a name stays under it, so a wrong alias can be taken out.
    expect(h.old.get(A)).toMatchObject({ failed: 1, passed: 3, evidence: { commit: 'c0' } });
    expect(h.old.get(Z)).toBeUndefined();
  });

  test('records of both names are counted each under its own', () => {
    const aliases = [{ from: JSON.parse(A), to: JSON.parse(Z) }];
    const runs: Run[] = [{ r: 'FP' }, {}, ...later(6)];
    const { history: h } = compactHistory(history(runs), { settings: SMALL, aliases });
    expect(h.old.get(A)).toMatchObject({ passed: 1, failed: 1, evidence: { commit: 'c0' } });
    expect(h.old.get(Z)).toMatchObject({ passed: 3, failed: 0, evidence: null });
    expect(statuses(h, { settings: SMALL, aliases }).tests.find((t) => t.id === Z)).toMatchObject({
      id: Z,
      evidence: null,
    });
  });
});

describe('nothing is lost when records add nothing', () => {
  const aliases = [{ from: JSON.parse(A), to: JSON.parse(id('z')) }];
  const renamed = [...LIST.filter((test) => test !== A), id('z')].sort();

  test('a collision keeps the evidence under the old id', () => {
    const first = compact(history(['FP', ...passes(3)])).history;
    const run = (n: number): History => record(n, { list: renamed });
    // Two different records under one run key: they can't be told apart.
    const twin = record(9, { list: renamed, runId: '1005', commit: 'twin' });
    const next = mergeHistories([first, run(4), run(5), twin, run(6), run(7), run(8)]);
    const { history: h } = compactHistory(next, { settings: SMALL, aliases });
    expect(h.old.get(A)?.evidence).toMatchObject({ commit: 'c0' });
  });

  test('a window in which no run listed its tests removes none', () => {
    const first = compact(history(['FP', ...passes(3)])).history;
    const broken = [4, 5, 6].map((n) =>
      recordOnly(
        madeRecord(n, { tests: { kind: 'none', reason: 'no-report' }, runProblems: 1 }, [], []),
        1,
      ),
    );
    const { history: h } = compact(mergeHistories([first, ...broken]));
    expect(h.old.get(A)?.evidence).toMatchObject({ commit: 'c0' });
  });
});

describe('the size limit of design 8.6', () => {
  const full = history(['FP', ...passes(29)]);
  const limited = (historyMaxBytes: number) =>
    readSettings({ historyMaxBytes, historyMinRuns: 5, failureRate: 0.5 });
  const sizeOf = (windowRuns: number) =>
    compact(full, readSettings({ windowRuns, failureRate: 0.5 })).bytes;

  test('the oldest runs go first', () => {
    const result = compact(full, limited(sizeOf(12)));
    expect([result.runs, result.history.oldRuns]).toEqual([12, 18]);
    expect(result.messages).toEqual([
      'history holds 12 of 200 runs because of the size limit; raise history-max-size',
    ]);
  });

  test('then the old counts of tests that never failed', () => {
    const limit = sizeOf(5) - 1;
    const result = compact(full, limited(limit));
    expect(result.bytes).toBeLessThanOrEqual(limit);
    expect([...result.history.old.keys()]).toEqual([A]);
    expect(result.runs).toBe(5);
  });

  test('then history is off, with the reason', () => {
    const result = compact(full, limited(1000));
    expect(result.content).toBeNull();
    expect(result.messages).toEqual([
      'history is off: 5 runs need 0 MB and the limit is 0 MB; raise history-max-size',
    ]);
  });

  test('a history under the limit has no message', () => {
    expect(compact(full, DEFAULT_SETTINGS).messages).toEqual([]);
  });
});

test('no run is counted twice after any mix of merging and compacting', async () => {
  const files = Array.from({ length: 12 }, (_, n) => record(n, { r: n % 3 ? 'P' : 'FP' }));
  const step = fc.record({
    add: fc.subarray(
      files.map((_, n) => n),
      { minLength: 1, maxLength: 4 },
    ),
    compact: fc.boolean(),
  });
  await fc.assert(
    fc.property(fc.array(step, { minLength: 1, maxLength: 8 }), (steps) => {
      let h = files[0] as History;
      const seen = new Set([0]);
      for (const next of steps) {
        const cutoff = h.cutoff?.startedAt ?? '';
        h = mergeHistories([h, ...next.add.map((n) => files[n] as History)]);
        for (const n of next.add) seen.add(n);
        if (next.compact) h = compact(h).history;
        expect((h.cutoff?.startedAt ?? '') >= cutoff).toBe(true);
        expect(h.oldRuns + runIds(h)).toBeLessThanOrEqual(seen.size);
        const old = counts(h);
        const raw = status(h);
        const results =
          (old?.passed ?? 0) + (old?.failed ?? 0) + (raw?.passes ?? 0) + (raw?.failures ?? 0);
        expect(results).toBeLessThanOrEqual(seen.size);
      }
    }),
  );
});
