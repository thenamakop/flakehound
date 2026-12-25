import { describe, expect, test } from 'vitest';
import { accused, matrix, parseRaw, rightAnswer, score, tables } from './metrics.mjs';

const labels = { t001: 'stable', t002: 'stable', t003: 'random-5', t004: 'broken' };
const HEADER = 'seed,shape,runs,test,status,any,mixed,flip';
const raw = (status, { seed = 1, shape = 'a', runs = 10 } = {}) =>
  [HEADER, ...status.map((s, i) => `${seed},${shape},${runs},t00${i + 1},${s},0,0,0`), ''].join(
    '\n',
  );

describe('category against status', () => {
  test('counts each test once under its category and its status', () => {
    const rows = parseRaw(raw(['stable', 'insufficient data', 'flaky', 'broken']));
    expect(matrix(rows, labels)).toEqual({
      stable: { stable: 1, 'insufficient data': 1 },
      'random-5': { flaky: 1 },
      broken: { broken: 1 },
    });
  });

  test('a detector that calls everything flaky shows in the flaky column', () => {
    const rows = parseRaw(raw(['flaky', 'flaky', 'flaky', 'flaky']));
    expect(matrix(rows, labels)).toEqual({
      stable: { flaky: 2 },
      'random-5': { flaky: 1 },
      broken: { flaky: 1 },
    });
  });

  test('pools the seeds, and keeps shapes and numbers of runs apart', () => {
    const rows = [
      ...parseRaw(raw(['stable', 'stable', 'flaky', 'broken'])),
      ...parseRaw(raw(['stable', 'flaky', 'suspect', 'broken'], { seed: 2 })),
      ...parseRaw(raw(['stable', 'stable', 'flaky', 'broken'], { runs: 20 })),
    ];
    const files = tables(rows, labels);
    const csv = files['category-status.csv'];
    const markdown = files['results.md'];
    expect(csv).toContain(
      'shape,runs,category,tests,broken,flaky,suspect,insufficient data,stable,right\n',
    );
    expect(csv).toContain('a,10,stable,4,0,1,0,0,3,0\n');
    expect(csv).toContain('a,10,random-5,2,0,1,1,0,0,1\n');
    expect(csv).toContain('a,20,stable,2,0,0,0,0,2,0\n');
    expect(markdown).toContain('Shape (a), 10 runs');
  });

  test('keeps the shapes apart', () => {
    const rows = [
      ...parseRaw(raw(['stable', 'stable', 'flaky', 'broken'])),
      ...parseRaw(raw(['flaky', 'flaky', 'flaky', 'broken'], { shape: 'b' })),
    ];
    const csv = tables(rows, labels)['category-status.csv'];
    expect(csv).toContain('a,10,stable,2,0,0,0,0,2,0\n');
    expect(csv).toContain('b,10,stable,2,0,2,0,0,0,0\n');
  });

  test('seeds of two groups are refused', () => {
    const groups = { settings: [1, 2], reported: [3] };
    const of = (...seeds) => seeds.flatMap((seed) => parseRaw(raw(['stable'], { seed })));
    expect(() => tables(of(1, 2), labels, groups)).not.toThrow();
    expect(() => tables(of(1, 3), labels, groups)).toThrow('not all of one group');
  });

  test('a test without a label stops it', () => {
    expect(() => matrix(parseRaw(raw(['stable'])), {})).toThrow('t001');
  });
});

describe('the right answer for a test that must not be accused', () => {
  const defaults = { brokenAfter: 3, failureRate: 0.02, confidence: 0.95 };
  const of = (category, shape, runs, settings = defaults) =>
    rightAnswer(category, shape, runs, settings);

  // Shape (c): first run attempts only, so 200 records give 100 results. 149 passes are needed.
  test('in shape (c) half of the records count', () => {
    expect(of('stable', 'c', 200)).toBe('insufficient data');
    // At a failure rate of 0.05 the number needed is 59.
    expect(of('stable', 'c', 200, { ...defaults, failureRate: 0.05 })).toBe('stable');
  });

  // Shape (b) at 200 records: the push runs of commits 20, 48, 76 and 89 are outages, so 196
  // passes are left; the nightly runs after 20, 48 and 76 pass. At 50 records: 49 passes.
  test('an outage counts as neither a pass nor a failure', () => {
    expect(of('outage', 'b', 200)).toBe('stable');
    expect(of('outage', 'b', 50)).toBe('insufficient data');
    expect(of('outage', 'a', 20)).toBe('insufficient data');
  });

  test('broken while the last results fail, and not after a pass', () => {
    expect(of('broken', 'a', 10)).toBe('broken');
    // In (c) the 3rd result that counts is in record 5.
    expect([of('broken', 'c', 4), of('broken', 'c', 5)]).toEqual(['insufficient data', 'broken']);
    expect(of('broken', 'a', 10, { ...defaults, brokenAfter: 11 })).toBe('insufficient data');
    // Fixed at commit 30.
    expect([of('fixed', 'a', 20), of('fixed', 'a', 50)]).toEqual(['broken', 'insufficient data']);
    expect([of('fixed', 'a', 178), of('fixed', 'a', 177)]).toEqual(['stable', 'insufficient data']);
    // Fails in commits 60 to 69.
    expect(of('regression', 'a', 62)).toBe('broken');
    expect(of('regression', 'a', 70)).toBe('insufficient data');
  });

  // The regression fails in commits 60 to 69: two fail by run 61, three by run 62.
  test('as many of the last results must fail as brokenAfter says', () => {
    expect(of('regression', 'a', 61)).toBe('insufficient data');
    expect(of('regression', 'a', 61, { ...defaults, brokenAfter: 2 })).toBe('broken');
    expect(of('regression', 'a', 62, { ...defaults, brokenAfter: 4 })).toBe('insufficient data');
    expect(of('broken', 'a', 10, { ...defaults, brokenAfter: 4 })).toBe('broken');
  });

  test('a flaky test is to be called flaky', () => {
    expect(of('random-1', 'a', 10)).toBe('flaky');
  });
});

describe('precision, recall and F1', () => {
  // f1 to f4 are flaky; the others must not be accused.
  const of = {
    f1: 'random-1',
    f2: 'random-20',
    f3: 'order',
    f4: 'timing',
    s1: 'stable',
    o1: 'outage',
    b1: 'broken',
  };
  const rows = (statuses, seed = 1) =>
    Object.keys(of).map((test, i) => ({ seed, test, status: statuses[i], any: '0', flip: '0' }));
  const everything = rows(Array(7).fill('flaky'));
  const nothing = rows(Array(7).fill('insufficient data'));

  test('a detector that calls everything flaky', () => {
    const with_ = score(everything, of, 'flaky', { outages: true });
    expect(with_).toMatchObject({ tp: 4, fp: 3, fn: 0, recall: { value: 1 } });
    expect(with_.precision.value).toBeCloseTo(4 / 7, 10);
    expect(with_.f1.value).toBeCloseTo(8 / 11, 10);
    const without = score(everything, of, 'flaky', { outages: false });
    expect(without).toMatchObject({ tp: 4, fp: 2, fn: 0 });
  });

  test('a detector that calls nothing', () => {
    const found = score(nothing, of, 'flaky', { outages: true });
    expect(found).toMatchObject({ tp: 0, fp: 0, fn: 4, recall: { value: 0 }, f1: { value: 0 } });
    expect(found.precision).toEqual({ value: null });
  });

  test('flaky tests called broken, stable or suspect are misses', () => {
    const some = rows(['broken', 'stable', 'suspect', 'flaky', 'stable', 'stable', 'broken']);
    const flaky = score(some, of, 'flaky', { outages: true });
    expect(flaky).toMatchObject({ tp: 1, fp: 0, fn: 3 });
    expect(flaky.missed).toEqual({ broken: 1, suspect: 1, 'insufficient data': 0, stable: 1 });
    expect(score(some, of, 'flaky or suspect', { outages: true })).toMatchObject({ tp: 2, fn: 2 });
  });

  test('a simple rule reads its own column', () => {
    const marked = nothing.map((row) => ({ ...row, flip: row.test === 'f1' ? '1' : '0' }));
    expect(score(marked, of, 'flip', { outages: true })).toMatchObject({ tp: 1, fn: 3 });
  });

  // Design 5.3: 10 failures in 100 runs give 5.5% to 17.4%. For F1 = 2J / (1 + J) the same ends
  // of J = TP / (TP + FP + FN) are put through the formula.
  test('the intervals, and the lowest and highest seed', () => {
    const one = { x: 'order' };
    for (let i = 0; i < 90; i++) one[`s${i}`] = 'stable';
    for (let i = 0; i < 9; i++) one[`y${i}`] = 'timing';
    const all = Object.keys(one).map((test) => ({ seed: 1, test, status: 'flaky' }));
    const found = score(all, one, 'flaky', { outages: true });
    expect(found).toMatchObject({ tp: 10, fp: 90, fn: 0 });
    expect([found.precision.low, found.precision.high]).toEqual([
      expect.closeTo(0.0552, 4),
      expect.closeTo(0.1744, 4),
    ]);
    expect([found.f1.low, found.f1.high]).toEqual([
      expect.closeTo((2 * 0.0552) / 1.0552, 3),
      expect.closeTo((2 * 0.1744) / 1.1744, 3),
    ]);
    const two = [...everything, ...rows(['flaky', ...Array(6).fill('insufficient data')], 2)];
    const seeds = score(two, of, 'flaky', { outages: true });
    expect(seeds.recall).toMatchObject({ value: 5 / 8, min: 0.25, max: 1 });
  });

  test('the share of each category that is wrongly accused', () => {
    expect(accused(everything, of, 'flaky')).toEqual([
      expect.objectContaining({ category: 'stable', called: 1, units: 1, share: 1 }),
      expect.objectContaining({ category: 'broken', called: 1, units: 1 }),
      expect.objectContaining({ category: 'outage', called: 1, units: 1 }),
    ]);
  });
});
