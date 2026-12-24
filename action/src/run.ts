// One step of the Action. Everything that reaches outside is in `deps`.
import { UsageError } from '@flakeverdict/node';
import { gateStep } from './gate.js';
import { type Inputs, readInputs } from './inputs.js';
import { collect, full, report, startStep } from './steps.js';

export interface Deps {
  io: {
    info(message: string): void;
    warn(message: string): void;
    error(message: string): void;
    output(name: string, value: string): void;
    summary(markdown: string): Promise<void>;
  };
  fetch: typeof fetch;
  /**
   * Uploads files, which are all in `folder`, as one artifact, and gives its id where known. `raw`
   * uploads one file as it is: a browser can open it, and its name is the artifact's name.
   */
  upload(
    name: string,
    files: string[],
    folder: string,
    retentionDays: number,
    raw?: boolean,
  ): Promise<number | undefined>;
  now(): number;
}

const REASON =
  'https://github.com/thenamakop/flakeverdict/blob/master/docs/github-action.md#permissions';

/**
 * How a step ends when flakeverdict itself fails (design 11.1): reporting never turns a run red, and
 * `gate` changes nothing in either direction.
 */
export function codeAfterError(env: NodeJS.ProcessEnv): number {
  if (env.INPUT_MODE?.trim() !== 'gate') return 0;
  const outcome = env['INPUT_TEST-OUTCOME']?.trim();
  if (outcome === 'success') return 0;
  return outcome === 'failure' || outcome === 'cancelled' || outcome === 'skipped' ? 1 : 5;
}

/** The exit code of the step. Only a wrong input and `gate` can make it fail (design 11.1). */
export async function run(env: NodeJS.ProcessEnv, deps: Deps): Promise<number> {
  // Windows would run a git.exe that lies in the checkout. No program here is looked for there.
  process.env.NoDefaultCurrentDirectoryInExePath = '1';
  const { io } = deps;
  let inputs: Inputs;
  try {
    inputs = readInputs(env);
    // `gate` looks at the test result first, and `report` has no report files.
    if (inputs.mode !== 'report' && inputs.mode !== 'gate' && inputs.reports.length === 0) {
      throw new UsageError('input reports is missing: give report files or patterns, one per line');
    }
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    // A mistyped `gate` must not end with success.
    io.error(error.message);
    return 2;
  }
  if (env.GITHUB_EVENT_NAME === 'pull_request_target') {
    io.warn(
      `this event is not supported: pull_request_target lets untrusted code run with write access. Nothing was analyzed. See ${REASON}`,
    );
    return inputs.mode === 'gate' ? 2 : 0;
  }
  if (inputs.mode === 'gate') {
    try {
      return await gateStep(env, inputs, deps);
    } catch (error) {
      if (error instanceof UsageError) {
        io.error(error.message);
        return 2;
      }
      io.error(`flakeverdict failed: ${(error as Error).message}. Quarantine was not applied`);
      io.output('gate-result', 'tool-error');
      return codeAfterError(env);
    }
  }
  try {
    const step = startStep(env, inputs, deps);
    await { full, collect, report }[inputs.mode](step);
  } catch (error) {
    // Reporting never turns a green run red (design 11.1).
    io.warn(`flakeverdict failed: ${(error as Error).message}`);
  }
  return 0;
}
