// What each mode does with the results of this run (design 8.7, 10.4 and 11).
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  aliasMap,
  analyze,
  codeSpan,
  cutText,
  type History,
  isFailure,
  type JobKey,
  mergeHistories,
  type NewRecord,
  type Report,
  readSettings,
  renderHtml,
  renderMarkdown,
  type Settings,
  type Shown,
} from '@flakeverdict/core';
import {
  type Config,
  emptyHistory,
  loadConfig,
  projectRoot,
  readerWarnings,
  shownWith,
} from '@flakeverdict/node';
import { type Api, ApiError, githubApi } from './api.js';
import { keyName, reportName } from './artifacts.js';
import { writeComment } from './comment.js';
import { type Context, readContext } from './context.js';
import {
  historyMessages,
  type Item,
  type Merged,
  named,
  noFound,
  type Saving,
  type Search,
  type SentRecords,
  saveRuns,
  searchHistories,
  sentRecords,
} from './history.js';
import type { Inputs } from './inputs.js';
import { type Job, readJob, runStats } from './record.js';
import type { Deps } from './run.js';

/** Results were reported, and nothing outside the tests failed. */
const passedAll = (records: readonly NewRecord[]): boolean =>
  records.every(({ record }) => record.tests.kind === 'reported' && record.runProblems === 0);

/** Of network time, for the requests of a step together (design 10.4, *tunable*). */
export const BUDGET_MS = 10_000;
/** The same, for reading what the test jobs of this run sent to the report job (*tunable*). */
const RESULTS_MS = 60_000;

/** A client with a time limit of its own. Without a token GitHub refuses, and says so. */
export const client = (context: Context, inputs: Inputs, deps: Deps, budgetMs: number): Api =>
  githubApi({
    url: context.apiUrl,
    token: inputs.token ?? '',
    budgetMs,
    fetch: deps.fetch,
    now: deps.now,
  });

export interface Step {
  inputs: Inputs;
  deps: Deps;
  context: Context;
  api: Api;
  root: string;
  config: Config;
  /** Why `.flakeverdict/config.json` was not used. */
  configError: string | null;
  settings: Settings;
}

export function startStep(env: NodeJS.ProcessEnv, inputs: Inputs, deps: Deps): Step {
  const context = readContext(env);
  const root = projectRoot();
  const { config, error } = loadConfig(root);
  return {
    inputs,
    deps,
    context,
    api: client(context, inputs, deps, BUDGET_MS),
    root,
    config,
    configError: error,
    settings: readSettings({ historyMaxBytes: inputs.historyMaxBytes }),
  };
}

const saving = (step: Step, recordId: string, name: string, passed = false): Saving => ({
  upload: step.deps.upload,
  context: step.context,
  generation: step.config.generation,
  settings: step.settings,
  aliases: step.config.aliases,
  retentionDays: step.inputs.retentionDays,
  recordId,
  name,
  passed,
});

/** Reads the report files, and says what is wrong with them as a warning. */
async function readReportsOfJob(step: Step) {
  const { inputs, context, config, root, api, deps, configError } = step;
  const job = await readJob(inputs, context, { config, root, api, now: deps.now });
  const { read, files, missing } = job;
  const problems = read.job.rejected.map((error) => error.message);
  const found = read.job.tests.length + read.job.problems.length + read.job.rejected.length;
  if (files === 0 || found === 0) {
    problems.push(`no test results found (looked for ${inputs.reports.join(' ')})`);
  }
  for (const path of missing) {
    problems.push(`no such file: ${path}; this run was not added to history`);
  }
  if (configError) problems.push(`${configError}; this run was not added to history`);
  problems.push(...readerWarnings(read.job, inputs.dialect !== undefined));
  for (const problem of problems) deps.io.warn(problem);
  return {
    job,
    problems,
    /** False where a part of the run is missing or its names could be wrong. */
    complete: !configError && missing.length === 0,
    /** False where the failed tests of this job are not all known. */
    readable: files > 0 && missing.length === 0 && read.job.rejected.length === 0,
  };
}

const failedTests = (step: Step, records: readonly NewRecord[]): number => {
  const current = aliasMap(step.config.aliases);
  const failed = new Set<string>();
  for (const { record, list } of records) {
    for (const row of record.tests.kind === 'none' ? [] : record.tests.rows) {
      if (row.kind === 'skipped') continue;
      const passed = row.kind === 'attempts' && row.reported === 'passed';
      const attempts = row.kind === 'attempts' ? row.attempts : row.outcomes;
      if (!passed && attempts.some(isFailure)) {
        failed.add(current(list[row.test] as string));
      }
    }
  }
  return failed.size;
};

interface Judged {
  jobKey: JobKey;
  item: Item;
  report: Report;
}

/** All that was found for one job key, as one history. */
function foundHistory(found: Item['found']): History | null {
  const [first, ...rest] = found.histories;
  return first ? mergeHistories([first, ...rest]) : null;
}

/** Compares the records of one job key with its history. */
function judge(
  step: Step,
  search: Search,
  jobKey: JobKey,
  records: NewRecord[],
  shown: NewRecord[],
): Judged {
  const { context, config, settings } = step;
  const found = search.found.get(keyName(jobKey, step.config.generation));
  if (!found) throw new Error('the history of this job key was not searched');
  const all = foundHistory(found) ?? emptyHistory(jobKey, config.generation);
  // What this run sent may be in the history already. It is judged, not judged against.
  const own = new Set(records.map((r) => r.record.recordId));
  const history = { ...all, records: all.records.filter((r) => !own.has(r.recordId)) };
  const report = analyze(history, {
    current: shown,
    aliases: config.aliases,
    settings,
    // The other environments of this job: from earlier runs, or searched for in this one.
    others: [
      ...search.others,
      ...[...search.found.values()]
        .filter((other) => other !== found)
        .flatMap((other) => foundHistory(other) ?? []),
    ].filter((other) => other.jobKey.job === jobKey.job),
    ...(context.defaultBranch === null ? {} : { branch: context.defaultBranch }),
    pullRequest: context.pull !== null,
  });
  return { jobKey, item: { found, records }, report };
}

const megabytes = (bytes: number) => Number((bytes / 1_000_000).toFixed(1));

function sizeNote({ bytes, runs }: Merged['sizes'][number], step: Step, saved: Merged): string {
  const size = megabytes(bytes) || 'under 0.1';
  const which = saved.sizes.length > 1 ? ' (the largest of the jobs)' : '';
  return `history: ${size} of ${megabytes(step.inputs.historyMaxBytes)} MB, ${runs} ${runs === 1 ? 'run' : 'runs'}${which}`;
}

/** A part of a job key, as text of its own in a line that is written as it is. */
function part(text: string): string {
  const { text: kept, cut } = cutText(text, 200);
  if (!cut) return codeSpan(kept);
  return kept ? `${codeSpan(kept)} …` : '(too long to show)';
}
const shownKey = ({ job, environment }: JobKey): string =>
  `job ${part(job ?? 'unknown')} (${part(environment)})`;

/** Job keys that are named in one line, at most. */
const NAMED_KEYS = 5;

function some(keys: readonly JobKey[], name: (key: JobKey) => string): string {
  const names = keys.map(name).sort();
  const first = names.slice(0, NAMED_KEYS).join(', ');
  return names.length > NAMED_KEYS ? `${first} and ${names.length - NAMED_KEYS} more` : first;
}

/**
 * The job keys of a re-run for which nothing of an earlier attempt is there to compare with: no
 * artifact of it, and no record of it in a history that another run saved (design 8.3).
 */
function withoutEarlier({ context }: Step, search: Search, judged: readonly Judged[]): JobKey[] {
  if (!search.listedOwn) return [];
  return judged.flatMap(({ jobKey, item: { found, records } }) => {
    const seen = [
      ...records.map((one) => one.record),
      ...found.histories.flatMap((history) => history.records),
    ];
    const there = seen.some(
      ({ key }) => key.runId === context.runId && key.runAttempt < context.runAttempt,
    );
    return found.earlier || there ? [] : [jobKey];
  });
}

/** "Re-run all jobs" removes the artifacts of the earlier attempts, so what failed there is gone. */
function goneLine(keys: readonly JobKey[], all: number, name: (key: JobKey) => string): string {
  const which = keys.length === all ? '' : ` for ${some(keys, name)}`;
  return `no results of an earlier attempt of this run were found${which}, so a test that failed there and passed now is not shown as flaky. "Re-run all jobs" removes them, "Re-run failed jobs" keeps them. An earlier attempt may also have uploaded nothing, or its files have expired`;
}

/** The environments that sent results in the newest history, and whose key is not judged now. */
function silent({ config }: Step, search: Search): JobKey[] {
  // `others` holds only environments that were not asked for: none of them sent results now.
  return search.others
    .map((history) => history.jobKey)
    .filter((jobKey) => search.newest?.has(keyName(jobKey, config.generation)));
}

/**
 * The page, as an artifact of its own, with no failure message: others can read the artifacts of a
 * public repository. Gives the line of the summary that links to it, or nothing after a warning.
 */
async function uploadReport(
  { context, inputs, deps }: Step,
  reports: Shown[],
  notes: readonly string[],
  closing: readonly string[],
): Promise<string | null> {
  try {
    const name = reportName(context.runAttempt, randomUUID());
    const folder = mkdtempSync(join(context.temp, 'flakeverdict-'));
    const path = join(folder, name);
    writeFileSync(path, renderHtml(reports, { messages: false, closing }, notes));
    const id = await deps.upload(name, [path], folder, inputs.retentionDays, true);
    const { serverUrl, repository, runId } = context;
    return id === undefined
      ? `HTML report: the artifact ${codeSpan(name)}`
      : `[HTML report](${serverUrl}/${repository}/actions/runs/${runId}/artifacts/${id})`;
  } catch (error) {
    deps.io.warn(`the HTML report was not uploaded: ${(error as Error).message}`);
    return null;
  }
}

/** The summary, the outputs and the messages, once the history was saved or not. */
async function publish(
  step: Step,
  search: Search,
  judged: readonly Judged[],
  saved: Merged,
  extra: {
    shown: (one: Judged) => Omit<Shown, 'report'>;
    failed: number | null;
    problems: string[];
    notes?: string[];
    /** The reports were read, and the runner is not known to have failed. */
    passing: boolean;
    /** A report job read what every test job sent, so it knows which sent nothing. */
    allSent?: boolean;
  },
): Promise<void> {
  const { deps, inputs } = step;
  const general = [...search.warnings, ...saved.messages];
  const reports = judged.map((one, i) => {
    const messages = [
      // The first line of a report without history says this already.
      ...historyMessages(search, one.item.found, inputs.retentionDays, saved.state).filter(
        (m) => m !== 'no history yet' || one.report.window.records > 0,
      ),
      ...(i === judged.length - 1 ? [...general, ...extra.problems] : []),
    ];
    return {
      ...extra.shown(one),
      report: { ...one.report, warnings: [...one.report.warnings, ...messages] },
    };
  });
  const said = new Set([
    ...judged.flatMap((one) =>
      historyMessages(search, one.item.found, inputs.retentionDays, saved.state),
    ),
    ...general,
  ]);
  for (const message of said) {
    if (message === 'no history yet') deps.io.info(message);
    else deps.io.warn(message);
  }

  const largest = [...saved.sizes].sort((a, b) => b.bytes - a.bytes)[0];
  // Lines of the summary and of either comment, on their own, and the same as plain text.
  const apart: string[] = [];
  const plain: string[] = [];
  const gone = withoutEarlier(step, search, judged);
  if (gone.length > 0) {
    deps.io.warn(goneLine(gone, judged.length, named));
    apart.push(goneLine(gone, judged.length, shownKey));
    plain.push(goneLine(gone, judged.length, named));
  }
  // Not a warning: many projects run a smaller matrix on a pull request.
  const missing = extra.allSent ? silent(step, search) : [];
  if (missing.length > 0) {
    const silentLine = (name: (key: JobKey) => string) =>
      `no results in this run from ${some(missing, name)}, which sent results in the newest history`;
    apart.push(silentLine(shownKey));
    plain.push(silentLine(named));
  }
  const size = largest ? [sizeNote(largest, step, saved)] : [];
  const notes = [...(extra.notes ?? []), ...apart, ...size];

  if (extra.failed !== null) deps.io.output('failed-tests', String(extra.failed));
  if (judged.some((one) => one.report.window.records > 0)) {
    for (const status of ['flaky', 'suspect', 'broken'] as const) {
      // A test counts once, however many jobs of a matrix saw it.
      const rows = judged.flatMap((one) => one.report.tests).filter((t) => t.status === status);
      deps.io.output(`${status}-tests`, String(new Set(rows.map((t) => t.id)).size));
    }
  }
  deps.io.output('history', saved.state);
  const failed =
    (extra.failed ?? 0) > 0 ||
    judged.some(
      ({ report }) =>
        report.failures.length + report.unjudged.length > 0 ||
        report.runProblems.some((problem) => problem.count > 0),
    );
  const unsent = await comment(step, reports, notes, failed, { ...extra, apart });
  if (unsent) {
    deps.io.warn(unsent.replaceAll('**', ''));
    notes.unshift(unsent);
  }
  if (inputs.htmlReport) {
    const link = await uploadReport(step, reports, [...(extra.notes ?? []), ...plain], size);
    if (link) notes.push(link);
  }
  // Last, so that whatever went wrong before it can be said at its top.
  await deps.io.summary(renderMarkdown(reports, 'summary', notes));
}

/** Writes, updates or shortens the pull request comment, as the table of design 11.6 says. */
async function comment(
  step: Step,
  reports: Shown[],
  notes: string[],
  failed: boolean,
  { passing, notes: own = [], apart }: { passing: boolean; notes?: string[]; apart: string[] },
): Promise<string | null> {
  const { context, inputs, deps } = step;
  // Without a sign of either, an old comment is left as it is.
  if (!inputs.comment || !context.pull || (!failed && !passing)) return null;
  const { serverUrl, repository, runId, runAttempt, pull } = context;
  const run = `[run ${runId}](${serverUrl}/${repository}/actions/runs/${runId}/attempts/${runAttempt})`;
  const sha = /^[0-9a-f]{40}$/.test(pull.headSha) ? pull.headSha.slice(0, 7) : 'unknown';
  const about = `commit ${sha}, ${run}, which has the full summary`;
  // By its file, which is one: three workflows can all be named "Tests".
  const file = context.workflow?.slice(context.workflow.lastIndexOf('/') + 1);
  const who = `workflow ${part(file ?? 'unknown')}, job ${part(context.job ?? 'unknown')}`;
  const passed = `all tests passing in the latest run${own.map((n) => ` (${n})`).join('')}`;
  const text = failed
    ? renderMarkdown(reports, 'comment', [who, about, ...notes])
    : `${['## flakeverdict', who, passed, ...apart, about].join('\n\n')}\n`;
  // Its own time limit: the search may have used all of the step's.
  const api = client(context, inputs, deps, BUDGET_MS);
  return writeComment(api, context, { text, create: failed });
}

/** `mode: full`: one job does everything. */
export async function full(step: Step): Promise<void> {
  const { context, config, api, inputs, settings } = step;
  const { job, problems, complete, readable } = await readReportsOfJob(step);
  const { jobKey } = job.record.record.key;
  const search = await searchHistories(api, context, [jobKey], {
    generation: config.generation,
    maxBytes: settings.historyMaxBytes,
  });
  const judged = judge(step, search, jobKey, [job.record], [job.display]);
  const saved: Merged = complete
    ? await saveRuns(
        [judged.item],
        search,
        saving(
          step,
          job.record.record.recordId,
          keyName(jobKey, step.config.generation),
          inputs.job.status === 'success',
        ),
      )
    : { state: 'not-saved', messages: [], sizes: [] };
  await publish(step, search, [judged], saved, {
    shown: () => shownWith(job.read, job.display, aliasMap(config.aliases)),
    failed: readable ? failedTests(step, [job.display]) : null,
    problems,
    passing: readable && complete && inputs.job.status === 'success' && passedAll([job.record]),
  });
}

/** `mode: collect`: a test job of a matrix uploads its results and reads no history. */
export async function collect(step: Step): Promise<void> {
  const { deps } = step;
  const { job, complete, readable } = await readReportsOfJob(step);
  if (readable) deps.io.output('failed-tests', String(failedTests(step, [job.display])));
  if (!complete) {
    deps.io.output('history', 'not-saved');
    return;
  }
  const saved = await collectUpload(step, job);
  for (const message of saved.messages) deps.io.warn(message);
  deps.io.output('history', saved.state);
  deps.io.info(`results of this job sent to the report job: ${saved.state}`);
}

function collectUpload(step: Step, { record }: Job): Promise<Merged> {
  const { jobKey } = record.record.key;
  return saveRuns(
    [{ found: noFound(jobKey), records: [record] }],
    null,
    saving(
      step,
      record.record.recordId,
      keyName(jobKey, step.config.generation),
      step.inputs.job.status === 'success',
    ),
  );
}

/** `mode: report`: the one job after the test jobs. */
export async function report(step: Step): Promise<void> {
  const { context, config, api, settings, deps, configError } = step;
  const options = { generation: config.generation, maxBytes: settings.historyMaxBytes };
  const problems = configError ? [`${configError}; this run was not added to history`] : [];
  const nothing = (lines: readonly string[]) =>
    // Some of it quotes files of the project: it is shown as text, never as Markdown.
    deps.io.summary(`## flakeverdict\n\n${lines.map((line) => codeSpan(line)).join('\n\n')}\n`);
  let sent: SentRecords;
  try {
    sent = await sentRecords(client(context, step.inputs, deps, RESULTS_MS), context, options);
  } catch (error) {
    const denied = error instanceof ApiError && error.kind === 'permission';
    const message = `the results of the test jobs could not be read: ${(error as Error).message}${denied ? '. Is actions: read given?' : ''}`;
    deps.io.warn(message);
    await nothing([message]);
    return;
  }
  const read = sent.sent.length;
  const jobs = (count: number) => `${count} test ${count === 1 ? 'job' : 'jobs'}`;
  const counted = sent.mixed
    ? `${read} results of test jobs; after a re-run some jobs can not be told apart, so older results are counted too. Set the environment input`
    : `results from ${jobs(read)}`;
  const note =
    sent.unread === 0
      ? counted
      : `results from ${read} of ${jobs(read + sent.unread)}; ${sent.unread} could not be read${sent.denied ? '. Is actions: read given?' : ''}`;
  if (read === 0) {
    problems.push(
      sent.unread > 0
        ? note
        : 'no results from test jobs: each needs the flakeverdict step with mode: collect, and this job needs them in `needs`',
    );
  }
  problems.push(...sent.warnings);
  for (const problem of problems) deps.io.warn(problem);
  if (read === 0) {
    await nothing(problems);
    return;
  }

  const groups = new Map<string, { jobKey: JobKey; records: NewRecord[] }>();
  for (const { jobKey, record } of sent.sent) {
    const key = keyName(jobKey, step.config.generation);
    const group = groups.get(key) ?? { jobKey, records: [] };
    group.records.push(record);
    groups.set(key, group);
  }
  const ordered = [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, group]) => group);
  const search = await searchHistories(
    api,
    context,
    ordered.map((group) => group.jobKey),
    { ...options, read: sent.files },
  );
  const judged = ordered.map(({ jobKey, records }) =>
    judge(step, search, jobKey, records, records),
  );
  const saved: Merged = configError
    ? { state: 'not-saved', messages: [], sizes: [] }
    : await saveRuns(
        judged.map((one) => one.item),
        search,
        saving(step, randomUUID(), 'all'),
      );
  const records = sent.sent.map((one) => one.record);
  const unread = records.some(
    ({ record }) => record.tests.kind === 'none' && record.tests.reason === 'unreadable-report',
  );
  await publish(step, search, judged, saved, {
    shown: (one) => ({ run: runStats(one.item.records) }),
    // The failed tests of a job that was not read are not known.
    failed: unread || sent.unread > 0 || sent.mixed ? null : failedTests(step, records),
    problems,
    passing:
      !configError &&
      sent.unread === 0 &&
      sent.sent.every((one) => one.passed) &&
      passedAll(records),
    notes: [note],
    allSent: sent.unread === 0,
  });
}
