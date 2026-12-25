import { describe, expect, test } from 'vitest';
import {
  centralRange,
  comparisons,
  decidedBy,
  failedBy,
  flakyBy,
  runsFor,
  suspectAfter,
} from './theory.mjs';

test('the runs needed are those of design 5.2', () => {
  expect([0.2, 0.1, 0.05, 0.02, 0.01].map((p) => runsFor(p, 0.95))).toEqual([14, 29, 59, 149, 299]);
  expect(failedBy(0.5, 3)).toBe(0.875);
});

describe('a pair of runs on one commit', () => {
  // At p = 0.5 a pair differs half the time.
  test('in shape (b) there is one for every 5 records', () => {
    expect(flakyBy(0.5, 'b', 4)).toBe(0);
    expect(flakyBy(0.5, 'b', 10)).toBe(0.75);
  });

  // Commit 20 is an outage: only a passing push and a failing nightly run count there.
  test('a push failure in an outage is left out', () => {
    expect(flakyBy(0.5, 'c', 40)).toBeCloseTo(1 - 0.5 ** 19 * 0.75, 12);
  });
});

describe('suspect', () => {
  // The table of design 4.5, in percent.
  test.each([
    { p: 0.01, shares: [0.0, 0.1, 1.2, 7.6, 31.8] },
    { p: 0.05, shares: [0.6, 5.7, 43.2, 87.3, 99.7] },
    { p: 0.2, shares: [17.7, 70.9, 99.8, 100.0, 100.0] },
  ])('three streaks at p = $p', ({ p, shares }) => {
    const found = [10, 20, 50, 100, 200].map((n) => Number((100 * suspectAfter(p, n)).toFixed(1)));
    expect(found).toEqual(shares);
  });

  // Every sequence of 12 runs, counted one by one.
  test('with outages, and with broken coming first', () => {
    const outages = [3, 6];
    let streaks = 0;
    let notBroken = 0;
    for (let bits = 0; bits < 2 ** 12; bits++) {
      const failed = Array.from({ length: 12 }, (_, i) => Boolean(bits & (1 << i)));
      // A failure in an outage counts only when the next run fails too.
      const sample = failed.filter((f, i) => !(f && outages.includes(i + 1) && !failed[i + 1]));
      const series = sample.filter((f, i) => f && !sample[i - 1]).length;
      if (series < 3) continue;
      streaks++;
      if (!sample.slice(-3).every(Boolean)) notBroken++;
    }
    expect(suspectAfter(0.5, 12, { outages })).toBeCloseTo(streaks / 4096, 12);
    expect(suspectAfter(0.5, 12, { outages, precedence: true })).toBeCloseTo(notBroken / 4096, 12);
    expect(notBroken).toBeLessThan(streaks);
  });
});

test('the central 99% of a binomial count', () => {
  // Of 1024: 1 gives 0, 11 give 1 or less.
  expect(centralRange(10, 0.5)).toEqual([1, 9]);
  expect(centralRange(150, 0)).toEqual([0, 0]);
  expect(centralRange(150, 1)).toEqual([150, 150]);
  // The other side of a share near 1.
  const [low, high] = centralRange(150, 0.1);
  expect(centralRange(150, 0.9)).toEqual([150 - high, 150 - low]);
});

// Of 50 tests each: none failed where most should have, all failed where not all should have.
test('a count below the range is a gap, as one above it is', () => {
  const labels = { none: 'random-20', all: 'random-1' };
  const rows = (test, first_failed) =>
    Array.from({ length: 50 }, () => ({ test, shape: 'a', first_failed }));
  const first = [...rows('none', ''), ...rows('all', '1')];
  const found = comparisons({ raw: [], first, calls: [] }, labels);
  expect(found.map((c) => [c.observed, c.gap])).toEqual([
    ...Array(3).fill([50, true]),
    ...Array(3).fill([0, true]),
  ]);
});

test('rerun has decided once it has seen a pass and a failure', () => {
  expect(decidedBy(0.5, 1)).toBe(0);
  expect(decidedBy(0.5, 3)).toBe(0.75);
});
