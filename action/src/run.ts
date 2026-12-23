// One step of the Action. Everything that reaches outside is in `deps`.
import { UsageError } from '@flakeverdict/node';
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
  /** Uploads files, which are all in `folder`, as one artifact. */
  upload(name: string, files: string[], folder: string, retentionDays: number): Promise<void>;
  now(): number;
}

const REASON =
  'https://github.com/thenamakop/flakeverdict/blob/master/docs/designs/detection-model.md#95-token-and-permissions';

/** The exit code of the step. Only a wrong input and `gate` can make it fail (design 11.1). */
export async function run(env: NodeJS.ProcessEnv, deps: Deps): Promise<number> {
  const { io } = deps;
  let inputs: Inputs;
  try {
    inputs = readInputs(env);
    if (inputs.mode !== 'report' && inputs.reports.length === 0) {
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
    // Ticket 40. Until then a gate step must stay red.
    io.error('mode gate is not ready yet, so the result can not be checked');
    return 1;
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
