import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import {
  failureRate,
  lowerLimit,
  rerunBudget,
  rerunState,
  runsNeeded,
  upperLimit,
  wilson,
  zScore,
} from './confidence.js';
import { DEFAULT_SETTINGS, readSettings, SettingsError } from './settings.js';

const percent = (value: number) => (value * 100).toFixed(1);

// Every number below is copied from the tables of design section 5.
describe('runs needed (design 5.2)', () => {
  test.each([
    [0.2, 11, 14, 21],
    [0.1, 22, 29, 44],
    [0.05, 45, 59, 90],
    [0.02, 114, 149, 228],
    [0.01, 230, 299, 459],
  ])('p = %f', (p, at90, at95, at99) => {
    expect([runsNeeded(p, 0.9), runsNeeded(p, 0.95), runsNeeded(p, 0.99)]).toEqual([
      at90,
      at95,
      at99,
    ]);
  });

  test('is 149 at the defaults', () => {
    const { failureRate: p, confidence } = DEFAULT_SETTINGS;
    expect(runsNeeded(p, confidence)).toBe(149);
  });

  // `1 - rate` rounds to 1 here, so its logarithm is 0 and the answer used to be 1 run.
  test('a tiny rate or confidence is not rounded away', () => {
    expect(runsNeeded(1e-17, 0.95)).toBeGreaterThan(1e17);
    expect(runsNeeded(5e-324, 0.5)).toBe(Number.POSITIVE_INFINITY);
    expect(runsNeeded(1e-30, 1e-17)).toBeGreaterThan(1e12);
  });

  test('a rate of 0 is never seen, and a rate of 1 is seen at once', () => {
    expect(runsNeeded(0, 0.95)).toBe(Number.POSITIVE_INFINITY);
    expect(runsNeeded(1, 0.95)).toBe(1);
  });
});

describe('the Wilson range (design 5.3)', () => {
  test.each([
    [1, 10, '1.8', '40.4'],
    [3, 20, '5.2', '36.0'],
    [10, 100, '5.5', '17.4'],
    [4, 200, '0.8', '5.0'],
    [0, 50, '0.0', '7.1'],
  ])('%i failures in %i runs', (failures, runs, low, high) => {
    const range = wilson(failures, runs, 0.95);
    expect([percent(range.low), percent(range.high)]).toEqual([low, high]);
  });

  test('z is 1.96 for 95% confidence', () => {
    expect(zScore(0.95).toFixed(6)).toBe('1.959964');
  });

  test('with no run nothing is known', () => {
    expect(wilson(0, 0, 0.95)).toEqual({ low: 0, high: 1 });
  });
});

describe('only passes or only failures (design 5.4)', () => {
  test.each([
    [10, '25.9', '27.8'],
    [50, '5.8', '7.1'],
    [149, '2.0', '2.5'],
    [200, '1.5', '1.9'],
  ])('%i passes: the one-sided limit, not the upper end of the range', (n, limit, wrong) => {
    expect(percent(upperLimit(n, 0.95))).toBe(limit);
    expect(percent(wilson(0, n, 0.95).high)).toBe(wrong);
    expect(failureRate(0, n, 0.95)).toEqual({ kind: 'at-most', limit: upperLimit(n, 0.95) });
  });

  test.each([
    [3, '36.8'],
    [5, '54.9'],
    [14, '80.7'],
  ])('%i failures in a row', (n, limit) => {
    expect(percent(lowerLimit(n, 0.95))).toBe(limit);
    expect(failureRate(n, n, 0.95)).toEqual({ kind: 'at-least', limit: lowerLimit(n, 0.95) });
  });

  test('passes and failures give a rate and a range', () => {
    expect(failureRate(4, 200, 0.95)).toEqual({
      kind: 'range',
      rate: 0.02,
      ...wilson(4, 200, 0.95),
    });
  });

  test('with no run there is no claim', () => {
    expect(failureRate(0, 0, 0.95)).toEqual({ kind: 'none' });
    expect([upperLimit(0, 0.95), lowerLimit(0, 0.95)]).toEqual([1, 0]);
  });
});

describe('rerun (design 5.5)', () => {
  test.each([
    [3, 20, 56],
    [10, 100, 53],
    [4, 200, 149],
    [0, 40, 149],
    [0, 0, 149],
  ])('%i failures in %i runs gives a budget of %i', (failures, runs, budget) => {
    expect(rerunBudget(failures, runs, DEFAULT_SETTINGS)).toBe(budget);
  });

  test.each([
    [1, 1, 149, 'flaky'],
    [40, 0, 149, 'undecided'],
    [149, 0, 149, 'not-reproduced'],
    [0, 13, 149, 'undecided'],
    [0, 14, 149, 'fails-every-time'],
    [0, 0, 149, 'undecided'],
  ])('%i passes and %i failures of %i: %s', (passes, failures, budget, state) => {
    expect(rerunState(passes, failures, budget, DEFAULT_SETTINGS)).toBe(state);
  });
});

const counts = fc
  .tuple(fc.integer({ min: 1, max: 500 }), fc.double({ min: 0, max: 1, noNaN: true }))
  .map(([runs, share]) => [Math.round(runs * share), runs] as const);
const confidences = fc.double({ min: 0.5, max: 0.999, noNaN: true });

describe('properties of the range', () => {
  test('contains the observed rate and stays between 0 and 1', async () => {
    await fc.assert(
      fc.property(counts, confidences, ([failures, runs], confidence) => {
        const { low, high } = wilson(failures, runs, confidence);
        expect(low).toBeGreaterThanOrEqual(0);
        expect(high).toBeLessThanOrEqual(1);
        expect(low).toBeLessThanOrEqual(failures / runs);
        expect(high).toBeGreaterThanOrEqual(failures / runs);
      }),
    );
  });

  test('gets narrower with more results at the same rate', async () => {
    await fc.assert(
      fc.property(counts, fc.integer({ min: 2, max: 20 }), ([failures, runs], times) => {
        const width = (k: number, n: number) => wilson(k, n, 0.95).high - wilson(k, n, 0.95).low;
        expect(width(failures * times, runs * times)).toBeLessThan(width(failures, runs));
      }),
    );
  });
});

describe('settings', () => {
  // The window would be infinite, which JSON writes as null.
  test('a failure rate that needs more runs than can be counted is rejected', () => {
    expect(() => readSettings({ failureRate: 5e-324 })).toThrow(SettingsError);
    expect(() => readSettings({ failureRate: 5e-324 })).toThrow('failureRate');
  });

  test('start from the defaults', () => {
    // At this confidence a stable claim needs 228 passes, so the window grows to that.
    expect(readSettings({ confidence: 0.99 })).toEqual({
      ...DEFAULT_SETTINGS,
      confidence: 0.99,
      windowRuns: 228,
    });
  });

  test.each([
    ['failureRate', 0],
    ['failureRate', 1],
    ['confidence', 1],
    ['confidence', -0.5],
    ['rerunPassRate', Number.NaN],
  ])('%s = %f is rejected with a message that names it', (name, value) => {
    expect(() => readSettings({ [name]: value })).toThrow(SettingsError);
    expect(() => readSettings({ [name]: value })).toThrow(name);
  });
});
