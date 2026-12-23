// `flakehound gate`: known flaky tests stop blocking a build, and a red build never turns green
// without proof (design 9.6 and 11.2, ADR 0011). The decision itself is in the core.
import { appendFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  aliasMap,
  analyze,
  cutText,
  type Decision,
  type FailureState,
  gate,
  keyOf,
  matchFailures,
  type Report,
  type ReportedFailure,
  type ReportState,
  type RunnerState,
  readSettings,
  type Span,
  shortId,
  testName,
  testsFailed,
  type Verdict,
} from '@flakehound/core';
import { localRecord } from './analyze.js';
import { COMMON, DIALECTS, FORMATS, numberOf, oneOf } from './common.js';
import { fallback, UsageError } from './errors.js';
import { asText, emit, emitJson, inMarkdown, inTerminal, note } from './output.js';
import { emptyHistory, loadHistory, localJobKey, projectRoot } from './project.js';
import { findReports, missingFiles, type ReadReports, readReports, shownName } from './reports.js';
import { commandLine, couldNotStart, onStop, type Running, run } from './run.js';
import { baseCommit, readQuarantine, readTrusted, type Trusted, today } from './trusted.js';

const OPTIONS = {
  ...COMMON,
  'runner-exit': { type: 'string' },
  'started-at': { type: 'string' },
  base: { type: 'string' },
  'fail-on-new-flaky': { type: 'boolean', default: false },
  history: { type: 'string' },
  dialect: { type: 'string' },
  'max-tests': { type: 'string' },
  out: { type: 'string' },
} as const;

/** With a zone, because a time without one is read as another time on another machine. */
const ISO_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/i;
const LISTED = 100;

function timeOf(text: string): number {
  const time = ISO_TIME.test(text) ? Date.parse(text) : Number.NaN;
  if (Number.isNaN(time)) {
    throw new UsageError('--started-at must be an ISO time with a zone, as 2026-01-31T12:00:00Z');
  }
  return time;
}

/** Now, as the file system writes it. Its clock can lag behind the clock of the process. */
function fileTime(): number {
  const folder = mkdtempSync(join(tmpdir(), 'flakehound-gate-'));
  try {
    const mark = join(folder, 'start');
    writeFileSync(mark, '');
    return statSync(mark).mtimeMs;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

interface Ran {
  /** Null when a signal ended it. */
  code: number | null;
  startedAt: number;
}

/** Runs the command of the user. Null when it never started; 130 when the user stopped it. */
async function runTests(command: string): Promise<Ran | 'not-started' | 'stopped'> {
  const startedAt = fileTime();
  let running: Running | null = null;
  const stopping = onStop(() => running?.kill());
  try {
    running = run(command, { output: 'inherit' });
    const finished = await running.done;
    if (stopping.stopped()) return 'stopped';
    if (couldNotStart(command, finished)) {
      note(
        `could not start the command: ${finished.error ?? `${command} (exit ${finished.code})`}`,
      );
      return 'not-started';
    }
    return { code: finished.code, startedAt };
  } finally {
    stopping.off();
  }
}

interface Reports {
  state: ReportState;
  read: ReadReports | null;
  /** What to say about files that could not be used. */
  lines: Span[][];
}

/** The reports that count: written after the tests began, and readable. */
async function gather(
  patterns: readonly string[],
  startedAt: number | null,
  options: Parameters<typeof readReports>[1],
): Promise<Reports> {
  const files = findReports(patterns);
  // A report that was asked for and never written may be where the failure is.
  const gone: Span[][] = patterns
    .filter((p) => findReports([p]).length === 0)
    .map((name) => ['no report matches ', { name }, '. Quarantine does not apply']);
  if (files.length === 0) {
    const line = ['no report matches ', { name: patterns.join(' ') }];
    return { state: 'missing', read: null, lines: [line] };
  }
  const fresh = files.filter((file) => startedAt === null || statSync(file).mtimeMs >= startedAt);
  const older: Span[][] = files
    .filter((file) => !fresh.includes(file))
    .map((file) => [{ name: shownName(file) }, ' is older than this test run, so it was rejected']);
  const lines = [...gone, ...older];
  if (fresh.length === 0) return { state: 'stale', read: null, lines };
  const read = await readReports(fresh, options);
  const { rejected, reports } = read.job;
  for (const { report, reason, line } of rejected) {
    const at = line === null ? '' : ` (line ${line})`;
    lines.push([
      { name: report },
      ' was rejected: ',
      { name: `${reason}${at}` },
      '. Quarantine does not apply',
    ]);
  }
  if (reports.length === 0) return { state: 'rejected', read, lines };
  if (lines.length > 0) return { state: 'partial', read, lines };
  return { state: startedAt === null ? 'unproven' : 'fresh', read, lines };
}

function headline(
  { reason }: Decision,
  { failures, files, flaky }: { failures: number; files: number; flaky: readonly string[] },
): Span[][] {
  const one = (text: string): Span[][] => [[text]];
  switch (reason) {
    case 'tests-passed':
      return one('tests passed');
    case 'passed-with-failures':
      return one(
        `the runner passed, but the report has ${failures} failure${failures === 1 ? '' : 's'}; is it an old file?`,
      );
    case 'quarantined':
      // The count gives away a pattern that matched fewer reports than there should be.
      return one(
        `result changed to pass: all ${failures} reported failures are quarantined. Report files read: ${files}. Any other failure cause in this step is hidden.`,
      );
    case 'new-flaky':
      return flaky.map((id) => [
        'new flaky test: ',
        testName(id),
        ', and --fail-on-new-flaky is set',
      ]);
    case 'failed-outside-tests':
      return one('the runner failed outside the reported tests');
    case 'not-quarantined':
      return one('a reported failure is not quarantined');
    case 'runner-other':
      return one(
        'the runner reported a problem other than failed tests, so quarantine does not apply',
      );
    case 'partial-report':
      return one('quarantine does not apply, because a report could not be used');
    case 'age-unknown':
      return one(
        'quarantine is shown as advice only, because the report could be from an earlier run; use `flakehound gate -- <command>` or --started-at',
      );
    case 'advice-only':
      return one("quarantine is shown as advice only, because the runner's result was not given");
    case 'add-runner-exit':
      return one('add --runner-exit so that quarantine can apply');
    case 'no-failures':
      return one("no failures reported; the runner's result was not given");
    // The lines about the files have said why, or gate's own error has.
    case 'outcome-missing':
    case 'tool-error':
    case 'runner-stopped':
    case 'no-usable-report':
      return [];
  }
}

/** Why this failure is or is not excused, in the words of design 11.2. */
function reasonFor({ id, match }: ReportedFailure): Span[] {
  switch (match.kind) {
    case 'quarantined':
      return [`quarantined until ${match.entry.expiresAt}, owner `, { name: match.entry.owner }];
    case 'expired':
      return ['quarantine for ', testName(id), ` expired on ${match.expiresAt}`];
    case 'ambiguous':
      return [`quarantine does not apply: ${match.results} tests share this id`];
    case 'other-file':
      return ['quarantine does not apply: the entry is for ', { name: match.file ?? 'no file' }];
    case 'jest-no-file':
      return [
        'quarantine does not apply: the report names no file; set addFileAttribute: "true" in jest-junit',
      ];
    case 'not-quarantined':
      return [];
  }
}

/** Entries of the working tree, only to explain why a failure stays red. */
function notYetMerged(root: string, read: ReadReports, trusted: Trusted, today: string) {
  try {
    const options = { today, aliases: trusted.config.aliases };
    return new Set(
      matchFailures(read.job, readQuarantine(root), options)
        .filter((f) => f.match.kind === 'quarantined')
        .map((f) => f.id),
    );
  } catch {
    return new Set<string>();
  }
}

export async function gateCommand(args: string[]): Promise<number> {
  const end = args.indexOf('--');
  const before = args.slice(0, end < 0 ? args.length : end);
  // parseArgs reads a value that starts with `-` as another option.
  const exit = before.indexOf('--runner-exit');
  if (exit >= 0 && /^-\d+$/.test(before[exit + 1] ?? '')) {
    before.splice(exit, 2, `--runner-exit=${before[exit + 1]}`);
  }
  const words = end < 0 ? null : args.slice(end + 1);
  const { values, positionals } = parseArgs({
    args: before,
    allowPositionals: true,
    options: OPTIONS,
  });

  const format = oneOf(values.format, FORMATS, '--format') ?? 'table';
  const dialect = oneOf(values.dialect, DIALECTS, '--dialect');
  const maxTests = numberOf(values['max-tests'], '--max-tests', { whole: true });
  const given = values['runner-exit'];
  // PowerShell shows the code of a crashed process as a negative number.
  if (given !== undefined && !/^-?\d+$/.test(given)) {
    throw new UsageError('--runner-exit must be the exit code of the test command, such as 1');
  }
  if (words?.every((word) => word.trim() === '')) {
    throw new UsageError('put the test command after --');
  }
  if (words && (given !== undefined || values['started-at'] !== undefined)) {
    throw new UsageError('--runner-exit and --started-at are for results that gate did not run');
  }
  if (positionals.length === 0) {
    throw new UsageError('give the report files before --, as gate reports/*.xml -- <command>');
  }
  const command = words && commandLine(words);
  let startedAt = values['started-at'] === undefined ? null : timeOf(values['started-at']);

  // The commit and its files are fixed before the tests run.
  const root = projectRoot();
  const base = baseCommit(values.base);
  const trusted = readTrusted(root, base);

  let exitCode = given === undefined ? null : Number(given);
  if (command !== null) {
    const ran = await runTests(command);
    if (ran === 'stopped') return 130;
    if (ran === 'not-started') return 2;
    ({ code: exitCode, startedAt } = ran);
  }
  const known = command !== null || given !== undefined;
  // From here on, an error of flakehound ends with the runner's own code.
  fallback.code = gate({
    runner: !known ? 'unknown' : exitCode === 0 ? 'passed' : 'other',
    report: 'missing',
    failures: 'none',
    newFlaky: false,
    toolError: true,
    exitCode,
  }).code;
  process.exitCode = fallback.code;

  const { config } = trusted;
  const reports = await gather(positionals, startedAt, {
    dialect,
    maxTests,
    checkoutDir: root,
    rules: config.rules,
  });
  const { read, state } = reports;
  const day = today();
  const options = { today: day, aliases: config.aliases };
  const matched = read ? matchFailures(read.job, trusted.entries, options) : [];
  const problems = read?.job.problems ?? [];
  const failures: FailureState =
    problems.length > 0 || matched.some((f) => f.match.kind !== 'quarantined')
      ? 'some not'
      : matched.length > 0
        ? 'all quarantined'
        : 'none';

  // Verdicts, and the tests that are flaky by what this job's own reports show (design 11.2).
  let report: Report | null = null;
  let flaky: string[] = [];
  if (read && state !== 'rejected') {
    const stored = values.history ? loadHistory(values.history, config.generation) : null;
    if (stored?.problem) note(`history not used: ${stored.problem}`);
    const history = stored?.history ?? emptyHistory(localJobKey(), config.generation);
    const about = { rulesHash: config.rulesHash, checkoutDir: root };
    const record = localRecord(read, history, { ...about, job: { ...read.job, rejected: [] } });
    const past = history.records.filter((r) => r.key.runId !== record.record.key.runId);
    report = analyze(
      { ...history, records: past },
      { current: [record], aliases: config.aliases, settings: readSettings() },
    );
    if (values['fail-on-new-flaky']) {
      const shown = new Set(
        report.failures.filter((v) => v.verdict === 'flaky-on-this-commit').map((v) => v.id),
      );
      const current = aliasMap(config.aliases);
      const which = (test: (typeof read.job.tests)[number]) => shown.has(current(keyOf(test.id)));
      flaky = matchFailures(read.job, trusted.entries, { ...options, which })
        .filter((f) => f.match.kind !== 'quarantined')
        .map((f) => f.id);
    }
  }

  const runner: RunnerState = !known
    ? 'unknown'
    : exitCode === 0
      ? 'passed'
      : exitCode !== null &&
          testsFailed(
            exitCode,
            (read?.job.reports ?? []).map((r) => r.dialect),
          )
        ? 'tests'
        : 'other';
  const decision = gate({
    runner,
    report: state,
    failures,
    newFlaky: flaky.length > 0,
    toolError: false,
    exitCode,
  });
  process.exitCode = decision.code;

  const lines: Span[][] = [...reports.lines];
  if (!known && missingFiles(positionals).length > 0) {
    lines.push(["no test command was run; in PowerShell write '--'"]);
  }
  const verdicts = new Map<string, Verdict>(report?.failures.map((v) => [v.id, v]));
  const unmerged = read && base !== null ? notYetMerged(root, read, trusted, day) : null;
  for (const failure of matched.slice(0, LISTED)) {
    const verdict = verdicts.get(failure.id);
    lines.push([testName(failure.id), ` (${shortId(failure.id)})`]);
    const why = reasonFor(failure);
    const said: Span[] = verdict ? [verdict.text, why.length > 0 ? '; ' : ''] : [];
    if (said.length > 0 || why.length > 0) lines.push(['    ', ...said, ...why]);
    if (failure.match.kind !== 'quarantined' && unmerged?.has(failure.id)) {
      lines.push([
        '    this failure would be quarantined once the entry is on the base branch; merging this PR with this test red is expected',
      ]);
    }
  }
  if (matched.length > LISTED) lines.push([`and ${matched.length - LISTED} more failures`]);
  for (const { suite, name, failure } of problems.slice(0, LISTED)) {
    const message = failure.message || (read?.messages.get(failure.fingerprint ?? '') ?? '');
    lines.push([
      'problem outside any test: ',
      { name: `${suite} ${name}`.trim() },
      message ? ': ' : '',
      // A part of a secret would not be masked (design 9.3).
      { name: cutText(message.split('\n')[0] ?? '', 200).text },
    ]);
  }
  const red = matched.length + problems.length > 0;
  if (trusted.problem) {
    lines.push([
      'quarantine could not be read, so it was treated as empty: ',
      { name: trusted.problem },
    ]);
  } else if (base === null && red) {
    lines.push(['quarantine was not applied; add --base <commit>']);
  }
  const main = headline(decision, {
    failures: matched.length + problems.length,
    files: read?.job.reports.length ?? 0,
    flaky,
  });
  lines.push(...main);

  if (decision.reason === 'quarantined') toSummary(main, matched);

  if (format === 'json') {
    emitJson(
      {
        result: decision.reason,
        exitCode: decision.code,
        base,
        messages: lines.map(asText),
        failures: matched.map(({ id, file, match }) => ({
          id: JSON.parse(id),
          short: shortId(id),
          file,
          quarantine: match.kind,
          verdict: verdicts.get(id)?.verdict ?? null,
        })),
        problems: problems.length,
      },
      values.out,
    );
    return decision.code;
  }
  const outcome = decision.code === 0 ? 'pass' : 'fail';
  const tail = `flakehound gate: ${outcome} (exit ${decision.code})`;
  const render = format === 'md' ? inMarkdown : inTerminal;
  const body = lines.map((spans) => `${render(spans)}${format === 'md' ? '  ' : ''}`);
  emit(`${[...body, tail].join('\n')}\n`, values.out);
  return decision.code;
}

/** A changed result is also written where the run is read (design 11.3). */
function toSummary(main: Span[][], matched: readonly ReportedFailure[]): void {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  const names = matched.slice(0, LISTED).map((f) => `- ${inMarkdown([testName(f.id)])}`);
  try {
    appendFileSync(
      path,
      `**flakehound gate:** ${main.map(inMarkdown).join(' ')}\n\n${names.join('\n')}\n`,
    );
  } catch (error) {
    note(`the job summary was not written: ${(error as Error).message}`);
  }
}
