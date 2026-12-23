// Failure rates and runs needed, design 5.1 to 5.5.
import type { Settings } from './settings.js';

/** The only claims made about a failure rate. There is no single score (design 5.1). */
export type RateClaim =
  | { kind: 'none' }
  | { kind: 'at-most'; limit: number }
  | { kind: 'at-least'; limit: number }
  | { kind: 'range'; rate: number; low: number; high: number };

/** How many runs show a failure of a test that fails at `rate`, with this confidence. */
export function runsNeeded(rate: number, confidence: number): number {
  if (rate <= 0) return Number.POSITIVE_INFINITY;
  if (rate >= 1) return 1;
  // `log1p`, because `1 - rate` is 1 for a tiny rate.
  // The small step keeps a whole quotient from being rounded up by floating point error.
  return Math.max(1, Math.ceil(Math.log1p(-confidence) / Math.log1p(-rate) - 1e-9));
}

/** After this many passes and no failure, the failure rate is below the result. */
export const upperLimit = (passes: number, confidence: number): number =>
  passes > 0 ? 1 - (1 - confidence) ** (1 / passes) : 1;

/** After this many failures and no pass, the failure rate is above the result. */
export const lowerLimit = (failures: number, confidence: number): number =>
  failures > 0 ? (1 - confidence) ** (1 / failures) : 0;

/** The two-sided normal quantile, by Newton's method on the series of the normal distribution. */
export function zScore(confidence: number): number {
  const above = confidence / 2; // the area between 0 and z
  let z = 0;
  // Starting at 0 it approaches from below, because the distribution is concave there.
  for (let step = 0; step < 100; step++) {
    const density = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
    let term = z;
    let sum = z;
    for (let k = 3; Math.abs(term) > 1e-17 * Math.abs(sum); k += 2) {
      term *= (z * z) / k;
      sum += term;
    }
    const move = (above - density * sum) / density;
    z += move;
    if (Math.abs(move) < 1e-15) break;
  }
  return z;
}

/** The Wilson score interval (design 5.3). */
export function wilson(
  failures: number,
  runs: number,
  confidence: number,
): { low: number; high: number } {
  if (runs <= 0) return { low: 0, high: 1 };
  const z = zScore(confidence);
  const rate = failures / runs;
  const scale = 1 + (z * z) / runs;
  const center = (rate + (z * z) / (2 * runs)) / scale;
  const half = (z * Math.sqrt((rate * (1 - rate)) / runs + (z * z) / (4 * runs * runs))) / scale;
  // At the ends the exact values are 0 and 1; rounding would miss them by a little.
  return {
    low: failures === 0 ? 0 : center - half,
    high: failures === runs ? 1 : center + half,
  };
}

export function failureRate(failures: number, runs: number, confidence: number): RateClaim {
  if (runs <= 0) return { kind: 'none' };
  if (failures === 0) return { kind: 'at-most', limit: upperLimit(runs, confidence) };
  if (failures === runs) return { kind: 'at-least', limit: lowerLimit(runs, confidence) };
  return { kind: 'range', rate: failures / runs, ...wilson(failures, runs, confidence) };
}

/** How many runs `rerun` spends on a test with this history (design 5.5). */
export function rerunBudget(failures: number, runs: number, settings: Settings): number {
  const most = runsNeeded(settings.failureRate, settings.confidence);
  if (failures <= 0 || runs <= 0) return most;
  const { low } = wilson(failures, runs, settings.confidence);
  return Math.min(most, runsNeeded(low, settings.confidence));
}

export type RerunState = 'flaky' | 'not-reproduced' | 'fails-every-time' | 'undecided';

/** When `rerun` can stop for one test. A pass and a failure decide at once. */
export function rerunState(
  passes: number,
  failures: number,
  budget: number,
  settings: Settings,
): RerunState {
  if (passes > 0 && failures > 0) return 'flaky';
  if (failures === 0 && passes >= budget) return 'not-reproduced';
  if (passes === 0 && failures >= runsNeeded(settings.rerunPassRate, settings.confidence)) {
    return 'fails-every-time';
  }
  return 'undecided';
}
