// `mode: gate` (design 9.6 and 11.2). The decision is in the core; this finds what it needs. What the
// command line reads from the working machine, the Action reads from the event and from GitHub.
import { randomUUID } from 'node:crypto';
import {
  type Dialect,
  type RunnerState,
  type Span,
  testName,
  testsFailed,
} from '@flakeverdict/core';
import {
  baseCommit,
  CONFIG_PATH,
  emptyHistory,
  entriesIn,
  failureLines,
  type GateReports,
  gather,
  git,
  headline,
  InputError,
  inMarkdown,
  inTerminal,
  type Judged,
  judgeGate,
  LARGEST,
  LISTED,
  localJobKey,
  NO_CONFIG,
  notYetMerged,
  parseConfig,
  projectRoot,
  QUARANTINE_PATH,
  readTrusted,
  type Trusted,
  today,
  UsageError,
} from '@flakeverdict/node';
import { type Api, ApiError } from './api.js';
import { type Context, readContext } from './context.js';
import type { Inputs } from './inputs.js';
import type { Deps } from './run.js';
import { BUDGET_MS, client } from './steps.js';

const FULL_ID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** As the runner's result. Without a test step that ran to its end there is none to judge. */
function runnerState(outcome: string): 'passed' | 'failed' | 'stopped' | 'invalid' {
  if (outcome === 'success') return 'passed';
  if (outcome === 'failure') return 'failed';
  return outcome === 'cancelled' || outcome === 'skipped' ? 'stopped' : 'invalid';
}

const NO_RESULT = {
  invalid: {
    code: 2,
    reason: 'outcome-missing',
    says: "test-outcome is missing, so the test result can't be proven. Check the step id in steps.<id>.outcome",
  },
  stopped: {
    code: 1,
    reason: 'runner-stopped',
    says: 'the test step did not finish, so there is no result to check',
  },
};

/** A file of a commit through the API, or null where the answer is 404. */
async function fileAt(
  api: Api,
  context: Context,
  commit: string,
  path: string,
): Promise<string | null> {
  try {
    const file = await api.get<{
      type?: string;
      encoding?: string;
      content?: string;
      size?: number;
    }>(`/repos/${context.repository}/contents/${path}?ref=${commit}`);
    if (!(Number(file.size) <= LARGEST)) throw new InputError(`${path} is over ${LARGEST} bytes`);
    if (file.type !== 'file' || file.encoding !== 'base64') {
      throw new InputError(`${path} is not a file`);
    }
    return Buffer.from(file.content ?? '', 'base64').toString('utf8');
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Both files of `.flakeverdict/` from one commit, or neither. */
async function fromApi(api: Api, context: Context, commit: string): Promise<Trusted> {
  const quarantine = await fileAt(api, context, commit, QUARANTINE_PATH);
  const config = await fileAt(api, context, commit, CONFIG_PATH);
  // Without `contents: read` a private repository can answer 404 for a file that is there.
  if (quarantine === null || config === null) {
    await api.get(`/repos/${context.repository}/git/commits/${commit}`);
  }
  return {
    entries: quarantine === null ? [] : entriesIn(quarantine),
    config: config === null ? NO_CONFIG : parseConfig(config),
    problem: null,
  };
}

const held = (root: string, commit: string): boolean =>
  git(['cat-file', '-e', `${commit}^{commit}`], root, { GIT_NO_REPLACE_OBJECTS: '1' }) !== null;

/** The same for any commit: where the event names none, the default branch has the newest one. */
async function readFromGitHub(
  api: Api,
  context: Context,
  named: string | null,
  root: string,
): Promise<Trusted> {
  try {
    let commit = named;
    if (commit === null) {
      if (context.defaultBranch === null) throw new InputError('the default branch is not known');
      const branch = encodeURIComponent(context.defaultBranch);
      const newest = await api.get<{ sha?: unknown }>(
        `/repos/${context.repository}/commits/${branch}`,
      );
      if (typeof newest.sha !== 'string' || !FULL_ID.test(newest.sha)) {
        throw new InputError('GitHub named no commit of the default branch');
      }
      commit = newest.sha;
      if (held(root, commit)) return readTrusted(root, commit);
    }
    return await fromApi(api, context, commit);
  } catch (error) {
    const refused = error instanceof ApiError && [403, 404].includes(error.status ?? 0);
    const hint = refused ? '. Is contents: read given?' : '';
    return { entries: [], config: NO_CONFIG, problem: `${(error as Error).message}${hint}` };
  }
}

/**
 * When the job started, as the clock of the runner would show it. GitHub gives whole seconds, both
 * for the start and in the `Date` header, so this may reject a fresh file and never accepts an old
 * one. Null where either is not known: then the age of a report is not proven.
 */
async function jobStart(api: Api, context: Context, id: number | null): Promise<number | null> {
  if (id === null) return null;
  try {
    const job = await api.get<{ started_at?: string }>(
      `/repos/${context.repository}/actions/jobs/${id}`,
    );
    const started = Date.parse(job.started_at ?? '');
    const ahead = api.ahead();
    return Number.isNaN(started) || ahead === null ? null : started + 1000 - ahead;
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/** The words of the command line, where the Action has other names for what to do. */
function mainLines(judged: Judged, reports: GateReports): Span[][] {
  const { decision, matched, problems, flaky } = judged;
  if (decision.reason === 'new-flaky') {
    return flaky.map((id) => ['new flaky test: ', testName(id), ', and fail-on-new-flaky is set']);
  }
  if (decision.reason === 'age-unknown') {
    return [
      [
        'quarantine is shown as advice only, because the start of the job is not known, so the report could be from an earlier job. It needs actions: read, and the job-context input left at its default',
      ],
    ];
  }
  return headline(decision, {
    failures: matched.length + problems.length,
    files: reports.read?.job.reports.length ?? 0,
    flaky,
  });
}

/** Report text reaches the log only where GitHub reads no commands in it (design 9.3). */
function log(deps: Deps, lines: readonly string[]): void {
  const stop = randomUUID();
  deps.io.info(`::stop-commands::${stop}`);
  deps.io.info(lines.join('\n'));
  deps.io.info(`::${stop}::`);
}

/** The exit code of the step. */
export async function gateStep(
  env: NodeJS.ProcessEnv,
  inputs: Inputs,
  deps: Deps,
): Promise<number> {
  // First: a mistyped step id must never turn anything green.
  const result = runnerState(inputs.testOutcome);
  if (result === 'invalid' || result === 'stopped') {
    const { code, reason, says } = NO_RESULT[result];
    deps.io.error(says);
    deps.io.output('gate-result', reason);
    return code;
  }
  if (inputs.reports.length === 0) {
    throw new UsageError('input reports is missing: give report files or patterns, one per line');
  }

  const context = readContext(env);
  const root = projectRoot();
  const api = client(context, inputs, deps, BUDGET_MS);
  const named = baseCommit(undefined, deps.io.info, env);
  // With the commit in the checkout, its files cost no request, and its rules apply from the start.
  let fromCheckout = named !== null && held(root, named);
  let trusted: Trusted = fromCheckout
    ? readTrusted(root, named)
    : { entries: [], config: NO_CONFIG, problem: null };

  const read = (startedAt: number | null) =>
    gather(inputs.reports, startedAt, {
      dialect: inputs.dialect,
      maxTests: inputs.maxTests,
      checkoutDir: root,
      rules: trusted.config.rules,
    });
  const runner = (dialects: Dialect[]): RunnerState => {
    if (result === 'passed') return 'passed';
    const code = inputs.testExitCode;
    if (code === null) return 'failed';
    return testsFailed(code, dialects) ? 'tests' : 'other';
  };
  const day = today();
  const judge = (reports: GateReports) =>
    judgeGate(reports, {
      trusted,
      today: day,
      failOnNewFlaky: inputs.failOnNewFlaky,
      checkoutDir: root,
      history: () => emptyHistory(localJobKey(), trusted.config.generation),
      runner,
      exitCode: result === 'passed' ? 0 : (inputs.testExitCode ?? 1),
      pullRequest: context.pull !== null,
    });

  let reports = await read(null);
  let judged = judge(reports);
  // Asked only where the answer can matter: a failure, or a test that could be called new flaky.
  if (!fromCheckout && judged.matched.length + judged.flaky.length > 0) {
    trusted = await readFromGitHub(api, context, named, root);
    fromCheckout = true;
    // Names depend on the rules of that commit, so the reports are read again with them.
    reports = await read(null);
    judged = judge(reports);
  }
  // Red could turn green, or a passed run red, if the reports are of this job.
  if (['age-unknown', 'new-flaky'].includes(judged.decision.reason)) {
    const startedAt = await jobStart(api, context, inputs.job.checkRunId);
    if (startedAt !== null) {
      reports = await read(startedAt);
      judged = judge(reports);
    }
  }

  const { decision, matched } = judged;
  const unmerged =
    reports.read && named !== null ? notYetMerged(root, reports.read, trusted, day) : null;
  const lines: Span[][] = [...reports.lines, ...failureLines(judged, reports.read, unmerged)];
  if (trusted.problem) {
    lines.push([
      'quarantine could not be read, so it was treated as empty: ',
      { name: trusted.problem },
    ]);
  }
  const main = mainLines(judged, reports);
  lines.push(...main);
  const outcome = decision.code === 0 ? 'pass' : 'fail';
  log(deps, [...lines.map(inTerminal), `flakeverdict gate: ${outcome} (exit ${decision.code})`]);
  deps.io.output('gate-result', decision.reason);
  if (judged.unchecked) {
    deps.io.warn(
      'flakeverdict gate: fail-on-new-flaky was not checked, because quarantine could not be read; the log of this step says why',
    );
  }
  if (decision.code !== 0) {
    deps.io.error(`flakeverdict gate: fail (${decision.reason}); the log of this step says why`);
  }
  // A changed result is also written where the run is read (design 11.3).
  if (decision.reason === 'quarantined') {
    const names = matched.slice(0, LISTED).map((f) => `- ${inMarkdown([testName(f.id)])}`);
    await deps.io.summary(
      `**flakeverdict gate:** ${main.map(inMarkdown).join(' ')}\n\n${names.join('\n')}\n`,
    );
  }
  return decision.code;
}
