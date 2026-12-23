// Every combination of the inputs of `gate` (design 11.2), as a table worked out by hand.
import { describe, expect, test } from 'vitest';
import { gate } from './gate.js';

const RUNNERS = ['passed', 'tests', 'other', 'failed', 'unknown', 'invalid', 'stopped'] as const;
const REPORTS = ['fresh', 'unproven', 'partial', 'stale', 'rejected', 'missing'] as const;
const FAILURES = ['none', 'all quarantined', 'some not'] as const;
const FLAGS = [false, true] as const;

/** The runner's own exit code. The Action knows only `failed`, which is 1. */
const OWN = { passed: 0, tests: 1, other: 4, failed: 1, stopped: 1 } as const;
const own = (runner: string): number | null =>
  runner in OWN ? OWN[runner as keyof typeof OWN] : null;

/**
 * One line for each runner result and report state. The six digits are the exit codes for:
 * no failure, the same with a new flaky test, all quarantined, the same with a new flaky test,
 * some not quarantined, the same with a new flaky test.
 */
const TABLE: Record<(typeof RUNNERS)[number], Record<(typeof REPORTS)[number], string>> = {
  passed: {
    fresh: '010101',
    unproven: '010101',
    partial: '010101',
    stale: '000000',
    rejected: '000000',
    missing: '000000',
  },
  tests: {
    fresh: '110111',
    unproven: '111111',
    partial: '111111',
    stale: '111111',
    rejected: '111111',
    missing: '111111',
  },
  other: {
    fresh: '111111',
    unproven: '111111',
    partial: '111111',
    stale: '111111',
    rejected: '111111',
    missing: '111111',
  },
  failed: {
    fresh: '110111',
    unproven: '111111',
    partial: '111111',
    stale: '111111',
    rejected: '111111',
    missing: '111111',
  },
  unknown: {
    fresh: '011111',
    unproven: '011111',
    partial: '311111',
    stale: '333333',
    rejected: '333333',
    missing: '333333',
  },
  invalid: {
    fresh: '222222',
    unproven: '222222',
    partial: '222222',
    stale: '222222',
    rejected: '222222',
    missing: '222222',
  },
  stopped: {
    fresh: '111111',
    unproven: '111111',
    partial: '111111',
    stale: '111111',
    rejected: '111111',
    missing: '111111',
  },
};

const all = RUNNERS.flatMap((runner) =>
  REPORTS.flatMap((report) =>
    FAILURES.flatMap((failures) =>
      FLAGS.flatMap((newFlaky) =>
        FLAGS.map((toolError) => ({
          runner,
          report,
          failures,
          newFlaky,
          toolError,
          exitCode: own(runner),
        })),
      ),
    ),
  ),
);

describe('the combinations', () => {
  test('there are 504', () => {
    expect(all).toHaveLength(504);
  });

  test('without an error of its own, gate ends as the table says', () => {
    for (const runner of RUNNERS) {
      for (const report of REPORTS) {
        const codes = FAILURES.flatMap((failures) =>
          FLAGS.map((newFlaky) => {
            const input = { runner, report, failures, newFlaky, toolError: false };
            return gate({ ...input, exitCode: own(runner) }).code;
          }),
        ).join('');
        expect(codes, `${runner}, ${report}`).toBe(TABLE[runner][report]);
      }
    }
  });

  test('red turns green in 2 of them, both with all three proofs', () => {
    const green = all.filter(
      (input) => ['tests', 'other', 'failed'].includes(input.runner) && gate(input).code === 0,
    );
    expect(green.map((i) => [i.runner, i.report, i.failures, i.newFlaky, i.toolError])).toEqual([
      ['tests', 'fresh', 'all quarantined', false, false],
      ['failed', 'fresh', 'all quarantined', false, false],
    ]);
    for (const input of green) expect(gate(input).reason).toBe('quarantined');
  });

  test('an error of gate never changes a known runner result', () => {
    const known = all.filter((i) => i.toolError && i.runner in OWN);
    expect(known).toHaveLength(180);
    for (const input of known) expect(gate(input).code).toBe(input.exitCode);
    for (const input of all.filter((i) => i.toolError && i.runner === 'unknown')) {
      expect(gate(input).code).toBe(5);
    }
  });

  test('the own exit code of the runner is kept, whatever number it is', () => {
    const input = { report: 'fresh', failures: 'some not', newFlaky: false } as const;
    expect(gate({ ...input, runner: 'other', toolError: true, exitCode: 137 }).code).toBe(137);
    expect(gate({ ...input, runner: 'tests', toolError: true, exitCode: 100 }).code).toBe(100);
    // A signal ended it, so there is no number: the build stays red.
    expect(gate({ ...input, runner: 'other', toolError: true, exitCode: null }).code).toBe(1);
  });

  test('a code of which the system would keep only zero stays red', () => {
    const input = { report: 'fresh', failures: 'some not', newFlaky: false } as const;
    for (const exitCode of [256, 512, -256, 2 ** 32]) {
      expect(gate({ ...input, runner: 'other', toolError: true, exitCode }).code).toBe(1);
    }
  });

  test('an unusable or unfinished test step is never green', () => {
    const guarded = all.filter((i) => i.runner === 'invalid' || i.runner === 'stopped');
    expect(guarded).toHaveLength(144);
    for (const input of guarded) expect(gate(input).code).not.toBe(0);
  });
});

// The rows of the table in design 11.2, each with its reason.
describe('the rows of design 11.2', () => {
  const base = {
    runner: 'tests',
    report: 'fresh',
    failures: 'some not',
    newFlaky: false,
    toolError: false,
    exitCode: 1,
  } as const;

  test.each([
    ['rule 1, passed', { runner: 'passed', failures: 'none' }, 'tests-passed', 0],
    ['rule 1, not quarantined', {}, 'not-quarantined', 1],
    ['rule 2', { failures: 'none' }, 'failed-outside-tests', 1],
    ['rule 3, a failure', { runner: 'unknown' }, 'add-runner-exit', 1],
    [
      'rule 3, only quarantined',
      { runner: 'unknown', failures: 'all quarantined' },
      'advice-only',
      1,
    ],
    ['rule 3, nothing failed', { runner: 'unknown', failures: 'none' }, 'no-failures', 0],
    ['rule 4', { failures: 'all quarantined' }, 'quarantined', 0],
    ['another problem', { runner: 'other', failures: 'all quarantined' }, 'runner-other', 1],
    ['outcome missing', { runner: 'invalid' }, 'outcome-missing', 2],
    ['cancelled', { runner: 'stopped' }, 'runner-stopped', 1],
    ['rejected', { report: 'rejected' }, 'no-usable-report', 1],
    ['rejected, passed', { report: 'rejected', runner: 'passed' }, 'no-usable-report', 0],
    ['rejected, not given', { report: 'rejected', runner: 'unknown' }, 'no-usable-report', 3],
    ['old', { report: 'stale' }, 'no-usable-report', 1],
    ['none found', { report: 'missing', runner: 'unknown' }, 'no-usable-report', 3],
    ['one of several', { report: 'partial', failures: 'all quarantined' }, 'partial-report', 1],
    ['age unknown', { report: 'unproven', failures: 'all quarantined' }, 'age-unknown', 1],
    ['passed with failures', { runner: 'passed' }, 'passed-with-failures', 0],
    ['new flaky', { failures: 'all quarantined', newFlaky: true }, 'new-flaky', 1],
    ['new flaky, passed', { runner: 'passed', failures: 'none', newFlaky: true }, 'new-flaky', 1],
    ['gate failed', { runner: 'unknown', toolError: true, exitCode: null }, 'tool-error', 5],
  ] as const)('%s', (_, change, reason, code) => {
    expect(gate({ ...base, ...change })).toEqual({ code, reason });
  });
});
