import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { SettingsError } from '../analyze/settings.js';
import { keyOf } from '../ingest/normalize.js';
import { type History, positionOf, writeHistory } from './format.js';
import { aliasMap, collisions, mergeHistories, recordOnly } from './merge.js';
import type { RunRecord } from './record.js';
import { IDS, madeRecord } from './testing.js';

const one = (n: number, changes: Partial<RunRecord> = {}) => recordOnly(madeRecord(n, changes), 1);
const merged = (...histories: History[]) => mergeHistories(histories as [History, ...History[]]);
const numbers = (history: History) => history.records.map((r) => Number(r.key.runId) - 1000);

/** A full history whose old counts end with run `cutoff`. */
const full = (cutoff: number, oldRuns: number, passed: number, ...runs: number[]): History => ({
  ...merged(one(100), ...runs.map((n) => one(n))),
  records: runs.map((n) => madeRecord(n).record),
  kind: 'full',
  cutoff: positionOf(madeRecord(cutoff).record),
  oldRuns,
  old: new Map([
    [IDS[0] as string, { passed, failed: 0, firstSeen: '2026-12-01', evidence: null }],
  ]),
});

describe('old counts (design 8.4)', () => {
  const passed = (history: History) => history.old.get(IDS[0] as string)?.passed;

  test('come from the history with the latest cutoff, and are never added up', () => {
    const result = merged(full(3, 3, 3, 4, 5), full(5, 5, 5, 6));
    expect([result.oldRuns, passed(result)]).toEqual([5, 5]);
  });

  test('records at or before that cutoff are dropped', () => {
    expect(numbers(merged(full(3, 3, 3, 4, 5, 6), full(5, 5, 5), one(2), one(7)))).toEqual([6, 7]);
  });

  test('with one cutoff, the history that counted more runs is used', () => {
    expect(passed(merged(full(3, 9, 9), full(3, 3, 3)))).toBe(9);
    expect(passed(merged(full(3, 3, 3), full(3, 9, 9)))).toBe(9);
  });

  test('a record-only file never gives them', () => {
    const result = merged(one(9), full(3, 3, 3, 4));
    expect([result.kind, result.oldRuns, numbers(result)]).toEqual(['full', 3, [4, 9]]);
  });
});

test('copies with one record id are one record', () => {
  expect(numbers(merged(one(1), one(1), merged(one(1), one(2))))).toEqual([1, 2]);
});

test('records are sorted by start time, run id, attempt, shard and record id', () => {
  const at = '2026-12-01T00:00:00Z';
  const tied = (n: number, runId: string, runAttempt: number, shard: string | null) =>
    one(n, { startedAt: at, key: { ...madeRecord(0).record.key, runId, runAttempt, shard } });
  const later = one(1, { startedAt: '2026-12-01T00:00:00.5Z' });
  const result = merged(later, tied(2, '8', 2, null), tied(3, '9', 1, null), tied(4, '8', 1, 'b'));
  expect(result.records.map((r) => [r.key.runId, r.key.runAttempt])).toEqual([
    ['8', 1],
    ['8', 2],
    ['9', 1],
    ['1001', 1],
  ]);
});

test('histories of two jobs are not merged', () => {
  const other = { ...one(1), jobKey: { workflow: null, job: 'lint', environment: 'x' } };
  expect(() => merged(one(2), other)).toThrow('two job keys');
});

// Histories that overlap: each holds some of the runs, and some have compacted early ones.
const histories = fc
  .record({
    runs: fc.subarray([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    cutoff: fc.option(fc.integer({ min: 0, max: 8 })),
    oldRuns: fc.integer({ min: 0, max: 3 }),
    passed: fc.integer({ min: 0, max: 3 }),
  })
  .map(({ runs, cutoff, oldRuns, passed }): History => {
    if (cutoff === null) return merged(one(20), ...runs.map((n) => one(n)));
    return full(cutoff, oldRuns, passed, ...runs.filter((n) => n > cutoff));
  });

describe('rule 4 (design 2.8): without compaction', () => {
  const same = (a: History, b: History) => expect(writeHistory(a)).toBe(writeHistory(b));

  test('merging a history with itself changes nothing', async () => {
    await fc.assert(
      fc.property(histories, (a) => {
        same(merged(a, a), a);
      }),
    );
  });

  test('the order and the grouping of merges do not matter', async () => {
    await fc.assert(
      fc.property(histories, histories, histories, (a, b, c) => {
        const all = merged(a, b, c);
        same(merged(merged(a, b), c), all);
        same(merged(a, merged(b, c)), all);
        same(merged(c, b, a), all);
      }),
    );
  });

  test('no run is counted twice', async () => {
    await fc.assert(
      fc.property(histories, histories, (a, b) => {
        const { records, cutoff } = merged(a, b);
        expect(new Set(records.map((r) => r.recordId)).size).toBe(records.length);
        const last = cutoff ? Number(cutoff.runId) - 1000 : -1;
        expect(records.every((r) => Number(r.key.runId) - 1000 > last)).toBe(true);
      }),
    );
  });
});

const freeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) freeze(inner);
    Object.freeze(value);
  }
  return value;
};

test('rule 5 (design 2.8): merging never changes a record it was given', () => {
  const a = freeze(full(1, 1, 1, 2, 3));
  const b = freeze(one(4));
  expect(() => writeHistory(merged(a, b))).not.toThrow();
});

describe('colliding records (design 2.6)', () => {
  const run = (n: number, shard: string | null, runAttempt = 1) =>
    madeRecord(n, { key: { ...madeRecord(0).record.key, runAttempt, shard } }).record;

  test('two result sets of one run and attempt give the warning', () => {
    expect(collisions([run(1, null), run(2, null)])).toEqual([
      '2 result sets from job "test" in run 1000 (attempt 1) look identical.\n' +
        "flakeverdict can't tell which environment each came from, so it ignored them for history.\n" +
        'Fix: add this input to the flakeverdict step:\n' +
        // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub expression syntax, shown as written
        '    environment: ${{ toJSON(matrix) }}\n' +
        'If this job calls flakeverdict more than once, pass all report files to one call instead.',
    ]);
  });

  test.each([
    ['one shard twice', [run(1, 's1'), run(2, 's1')], 1],
    ['a shard and none', [run(1, null), run(2, 's1')], 1],
    ['two shards', [run(1, 's1'), run(2, 's2')], 0],
    ['two attempts', [run(1, null, 1), run(2, null, 2)], 0],
    ['one record twice', [run(1, null), run(1, null)], 0],
    ['nothing', [], 0],
  ])('%s', (_case, records, warnings) => {
    expect(collisions(records)).toHaveLength(warnings);
  });

  test('the records are kept', () => {
    const key = madeRecord(0).record.key;
    expect(merged(one(1, { key }), one(2, { key })).records).toHaveLength(2);
  });
});

describe('aliases (design 1.7)', () => {
  const id = (name: string): [string, string, string] => ['cart', 'cart.test.ts', name];
  const key = (name: string) => keyOf({ suite: 'cart', classname: 'cart.test.ts', name });
  const alias = (from: string, to: string) => ({ from: id(from), to: id(to) });

  test('a chain is followed to its end', () => {
    const current = aliasMap([alias('b', 'c'), alias('a', 'b')]);
    expect([key('a'), key('b'), key('c'), key('d')].map(current)).toEqual([
      key('c'),
      key('c'),
      key('c'),
      key('d'),
    ]);
  });

  test.each([
    ['a circle', [alias('a', 'b'), alias('b', 'c'), alias('c', 'a')]],
    ['itself', [alias('a', 'a')]],
    ['two new names', [alias('a', 'b'), alias('a', 'c')]],
  ])('%s is a configuration error that names the ids', (_case, aliases) => {
    expect(() => aliasMap(aliases)).toThrow(SettingsError);
    expect(() => aliasMap(aliases)).toThrow(key('a'));
  });
});
