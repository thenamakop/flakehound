// The inputs of `action.yml`, each checked before any work is done.
import type { Dialect } from '@flakeverdict/core';
import { DIALECTS, numberOf, oneOf, UsageError } from '@flakeverdict/node';

export const MODES = ['full', 'collect', 'report', 'gate'] as const;

export interface Inputs {
  mode: (typeof MODES)[number];
  reports: string[];
  environment: string | undefined;
  environmentFingerprint: string | undefined;
  /** As given. Only `gate` judges a value that is not known. */
  testOutcome: string;
  testExitCode: number | null;
  dialect: Dialect | undefined;
  maxTests: number | undefined;
  retentionDays: number;
  historyMaxBytes: number;
  comment: boolean;
  /** Upload the result as an HTML page, in `full` and `report`. */
  htmlReport: boolean;
  failOnNewFlaky: boolean;
  token: string | undefined;
  /** Null where the runner gave nothing: then nothing is assumed. */
  job: { checkRunId: number | null; status: string | null };
}

/** `${{ job.check_run_id }} ${{ job.status }}`, the default of the input. */
function jobContext(text: string): Inputs['job'] {
  const [, id, status] = /^(\d+)?(?:\s*(success|failure|cancelled))?$/.exec(text) ?? [];
  return { checkRunId: id ? Number(id) : null, status: status ?? null };
}

export function readInputs(env: NodeJS.ProcessEnv): Inputs {
  // The runner sets `INPUT_` and the name in capitals. Hyphens stay.
  const text = (name: string): string => env[`INPUT_${name.toUpperCase()}`]?.trim() ?? '';
  const given = (name: string): string | undefined => text(name) || undefined;
  const flag = (name: string, fallback: boolean): boolean => {
    const value = oneOf(given(name), ['true', 'false'], `input ${name}`);
    return value === undefined ? fallback : value === 'true';
  };
  const whole = (name: string) => numberOf(given(name), `input ${name}`, { whole: true });
  const exit = given('test-exit-code');
  if (exit !== undefined && !/^-?\d+$/.test(exit)) {
    throw new UsageError('input test-exit-code must be the exit code of the test command');
  }
  const megabytes = numberOf(given('history-max-size'), 'input history-max-size') ?? 15;
  return {
    mode: oneOf(given('mode'), MODES, 'input mode') ?? 'full',
    reports: text('reports')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    environment: given('environment'),
    environmentFingerprint: given('environment-fingerprint'),
    testOutcome: text('test-outcome'),
    testExitCode: exit === undefined ? null : Number(exit),
    dialect: oneOf(given('dialect'), DIALECTS, 'input dialect'),
    maxTests: whole('max-tests'),
    retentionDays: whole('retention-days') ?? 14,
    historyMaxBytes: Math.round(megabytes * 1_000_000),
    comment: flag('comment', true),
    htmlReport: flag('html-report', false),
    failOnNewFlaky: flag('fail-on-new-flaky', false),
    token: given('github-token'),
    job: jobContext(text('job-context')),
  };
}
