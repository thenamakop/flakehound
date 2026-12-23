// The one place that decides how `gate` ends (design 11.2). Red turns green only with the runner's
// own result, a report written after the tests began, and no failure that is not quarantined.
import type { Dialect } from '../ingest/model.js';

/**
 * What is known about the test run. `tests`: it ended with the runner's code for failed tests.
 * `other`: it failed for another reason. `failed`: it failed, and no code is known (the Action).
 * `invalid` and `stopped` are the Action's missing and unfinished test steps.
 */
export type RunnerState =
  'passed' | 'tests' | 'other' | 'failed' | 'unknown' | 'invalid' | 'stopped';

/** `unproven`: readable, of unknown age. `partial`: one of several is old or rejected. */
export type ReportState = 'fresh' | 'unproven' | 'partial' | 'stale' | 'rejected' | 'missing';

export type FailureState = 'none' | 'all quarantined' | 'some not';

export interface GateInput {
  runner: RunnerState;
  report: ReportState;
  /** Of the reports that count. */
  failures: FailureState;
  /** A new flaky test, with `--fail-on-new-flaky`. */
  newFlaky: boolean;
  /** flakeverdict itself failed. */
  toolError: boolean;
  /** The runner's own exit code. Null or absent when a signal ended it or none is known. */
  exitCode?: number | null;
}

export type GateReason =
  | 'outcome-missing'
  | 'tool-error'
  | 'runner-stopped'
  | 'tests-passed'
  | 'passed-with-failures'
  | 'new-flaky'
  | 'no-usable-report'
  | 'partial-report'
  | 'runner-other'
  | 'failed-outside-tests'
  | 'not-quarantined'
  | 'age-unknown'
  | 'quarantined'
  | 'add-runner-exit'
  | 'advice-only'
  | 'no-failures';

export interface Decision {
  code: number;
  reason: GateReason;
}

/**
 * Whether the code says "tests failed" for every runner whose report was read (design 11.3, point
 * 4). cargo-nextest uses 100 for that, and the others use 1.
 */
export const testsFailed = (code: number, dialects: readonly Dialect[]): boolean =>
  (dialects.length > 0 ? dialects : (['generic'] as const)).every(
    (dialect) => code === (dialect === 'nextest' ? 100 : 1),
  );

/**
 * The runner's own exit code, for an error of flakeverdict. A system keeps only the low byte, so a
 * code outside 1 to 255 could arrive as 0, which would turn red green.
 */
const redCode = (code: number | null | undefined): number =>
  typeof code === 'number' && code >= 1 && code <= 255 ? code : 1;

const end = (code: number, reason: GateReason): Decision => ({ code, reason });

export function gate(input: GateInput): Decision {
  const { runner, report, failures, newFlaky, toolError, exitCode } = input;
  // First, so that a mistyped step id can never turn anything green.
  if (runner === 'invalid') return end(2, 'outcome-missing');
  if (toolError) {
    // An error of flakeverdict changes nothing: the runner's own result stands.
    const own = runner === 'passed' ? 0 : runner === 'unknown' ? 5 : redCode(exitCode);
    return end(own, 'tool-error');
  }
  if (runner === 'stopped') return end(1, 'runner-stopped');

  const readable = report === 'fresh' || report === 'unproven' || report === 'partial';
  if (runner === 'unknown') {
    // Without the runner's result, gate can only add red.
    if (readable && newFlaky) return end(1, 'new-flaky');
    if (readable && failures !== 'none') {
      return end(1, failures === 'all quarantined' ? 'advice-only' : 'add-runner-exit');
    }
    if (report === 'fresh' || report === 'unproven') return end(0, 'no-failures');
    return end(3, report === 'partial' ? 'partial-report' : 'no-usable-report');
  }
  if (runner === 'passed') {
    if (!readable) return end(0, 'no-usable-report');
    if (newFlaky) return end(1, 'new-flaky');
    if (report === 'partial') return end(0, 'partial-report');
    return end(0, failures === 'none' ? 'tests-passed' : 'passed-with-failures');
  }
  if (!readable) return end(1, 'no-usable-report');
  if (newFlaky) return end(1, 'new-flaky');
  if (report === 'partial') return end(1, 'partial-report');
  if (runner === 'other') return end(1, 'runner-other');
  if (failures === 'none') return end(1, 'failed-outside-tests');
  if (failures === 'some not') return end(1, 'not-quarantined');
  if (report === 'unproven') return end(1, 'age-unknown');
  return end(0, 'quarantined');
}
