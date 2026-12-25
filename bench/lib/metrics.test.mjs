import { describe, expect, test } from 'vitest';
import { matrix, parseRaw, rightAnswer, tables } from './metrics.mjs';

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
    const { csv, markdown } = tables(rows, labels);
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
    const { csv } = tables(rows, labels);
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

  test('a flaky test is to be called flaky', () => {
    expect(of('random-1', 'a', 10)).toBe('flaky');
  });
});
