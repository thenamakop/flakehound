// Reading attempts from one test case, design 3.4.
import type { Attempt, Outcome } from './model.js';
import type { RawCase, RawResult } from './xml.js';

export interface Reading {
  attempts: [Attempt, ...Attempt[]];
  reported: Outcome;
  warning?: string;
}

const failure = ({ type, message, body }: RawResult) => ({ type, message, body });

const failed = (result: RawResult, duration = result.durationMs): Attempt => ({
  outcome: result.tag.endsWith('rror') ? 'error' : 'failed',
  durationMs: duration,
  failure: failure(result),
});

export function readAttempts({ results, durationMs }: RawCase): Reading {
  const passed: Attempt = { outcome: 'passed', durationMs };
  const skipped = results.filter((r) => r.tag === 'skipped');
  const main = results.filter((r) => r.tag === 'failure' || r.tag === 'error');
  const flaky = results.filter((r) => r.tag.startsWith('flaky'));
  const reruns = results.filter((r) => r.tag.startsWith('rerun'));
  const [first] = main;
  const [firstFlaky, ...moreFlaky] = flaky;

  if (results.length === 0) return { attempts: [passed], reported: 'passed' };
  if (skipped.length === results.length) {
    return { attempts: [{ outcome: 'skipped' }], reported: 'skipped' };
  }
  if (skipped.length === 0) {
    // The test case's own time belongs to the main failure, which is the first attempt.
    if (first && flaky.length === 0) {
      return {
        attempts: [failed(first, durationMs), ...reruns.map((r) => failed(r))],
        reported: 'failed',
      };
    }
    if (firstFlaky && reruns.length === 0 && main.every((r) => r.tag === 'failure')) {
      return {
        attempts: [failed(firstFlaky), ...moreFlaky.map((r) => failed(r)), passed],
        reported: first ? 'failed' : 'passed',
      };
    }
  }
  // Something is not `skipped` here. The attempt keeps that element's type, design 3.4.
  const [kept] = [...main, ...flaky, ...reruns] as [RawResult, ...RawResult[]];
  return {
    attempts: [failed(kept, durationMs)],
    reported: 'failed',
    warning: `unexpected mix of ${[...new Set(results.map((r) => r.tag))].join(', ')}`,
  };
}
