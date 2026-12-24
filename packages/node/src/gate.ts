// What `gate` reads and says, for the command line and the Action (design 9.6 and 11.2). The
// decision itself is in the core.
import { statSync } from 'node:fs';
import {
  aliasMap,
  analyze,
  cutText,
  type Decision,
  type Dialect,
  type FailureState,
  gate,
  type History,
  keyOf,
  matchFailures,
  type ParsedJob,
  type Report,
  type ReportedFailure,
  type ReportState,
  type RunnerState,
  readSettings,
  type Span,
  shortId,
  testName,
  type Verdict,
} from '@flakeverdict/core';
import { readQuarantine, type Trusted } from './quarantine.js';
import { localRecord } from './record.js';
import { findReports, type ReadReports, readReports, shownName } from './reports.js';
import { inMarkdown } from './spans.js';

/** Failures that are listed. */
export const LISTED = 100;

export interface GateReports {
  state: ReportState;
  read: ReadReports | null;
  /** What to say about files that could not be used. */
  lines: Span[][];
}

/** The reports that count: written after the tests began, and readable. */
export async function gather(
  patterns: readonly string[],
  startedAt: number | null,
  options: Parameters<typeof readReports>[1],
): Promise<GateReports> {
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

export function headline(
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
        'quarantine is shown as advice only, because the report could be from an earlier run; use `flakeverdict gate -- <command>` or --started-at',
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
export function notYetMerged(root: string, read: ReadReports, trusted: Trusted, today: string) {
  // Without the merged files every entry here would look new, and merged ones too.
  if (trusted.problem) return null;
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

export interface Judged {
  decision: Decision;
  matched: ReportedFailure[];
  problems: ParsedJob['problems'];
  /** Suites that count more failures than they show, where that keeps quarantine out. */
  missing: ParsedJob['missing'];
  /** Of the failures of this job, by id. */
  verdicts: Map<string, Verdict>;
  /** The new flaky tests that are not quarantined, with `--fail-on-new-flaky`. */
  flaky: string[];
  /** `--fail-on-new-flaky` was asked for and could not be checked. */
  unchecked: boolean;
}

export interface JudgeOptions {
  trusted: Trusted;
  today: string;
  failOnNewFlaky: boolean;
  checkoutDir: string;
  /** A failure that is new is said to be new on this pull request. */
  pullRequest?: boolean;
  /** Asked only when there are reports to compare. */
  history: () => History;
  /** What the runner's result says, once the dialects of the reports are known. */
  runner: (dialects: Dialect[]) => RunnerState;
  exitCode: number | null;
}

/** What the reports of this job mean for `gate` (design 11.2). The decision is in the core. */
export function judgeGate({ read, state }: GateReports, options: JudgeOptions): Judged {
  const { trusted, today, checkoutDir } = options;
  const { config } = trusted;
  const at = { today, aliases: config.aliases };
  const matched = read ? matchFailures(read.job, trusted.entries, at) : [];
  const problems = read?.job.problems ?? [];
  const failures: FailureState =
    problems.length > 0 || matched.some((f) => f.match.kind !== 'quarantined')
      ? 'some not'
      : matched.length > 0
        ? 'all quarantined'
        : 'none';

  // Without the quarantine that could not be read, it is not known whether a flaky test is new:
  // then the runner's own result stands.
  const unchecked = options.failOnNewFlaky && trusted.problem !== null;

  // Verdicts, and the tests that are flaky by what this job's own reports show (design 11.2).
  let report: Report | null = null;
  let flaky: string[] = [];
  if (read && state !== 'rejected') {
    const history = options.history();
    const about = { rulesHash: config.rulesHash, checkoutDir };
    const record = localRecord(read, history, { ...about, job: { ...read.job, rejected: [] } });
    const past = history.records.filter((r) => r.key.runId !== record.record.key.runId);
    report = analyze(
      { ...history, records: past },
      {
        current: [record],
        aliases: config.aliases,
        settings: readSettings(),
        pullRequest: options.pullRequest ?? false,
      },
    );
    if (options.failOnNewFlaky && !unchecked) {
      const shown = new Set(
        report.failures.filter((v) => v.verdict === 'flaky-on-this-commit').map((v) => v.id),
      );
      const current = aliasMap(config.aliases);
      const which = (test: (typeof read.job.tests)[number]) => shown.has(current(keyOf(test.id)));
      flaky = matchFailures(read.job, trusted.entries, { ...at, which })
        .filter((f) => f.match.kind !== 'quarantined')
        .map((f) => f.id);
    }
  }

  const runner = options.runner((read?.job.reports ?? []).map((r) => r.dialect));
  // A failure that is counted and not shown may be one that is not quarantined. It changes nothing
  // for a passed run.
  const missing = runner === 'passed' ? [] : (read?.job.missing ?? []);
  const whole = state === 'fresh' || state === 'unproven';

  const decision = gate({
    runner,
    report: missing.length > 0 && whole ? 'partial' : state,
    failures,
    newFlaky: flaky.length > 0,
    toolError: false,
    exitCode: options.exitCode,
  });
  const verdicts = new Map<string, Verdict>(report?.failures.map((v) => [v.id, v]));
  return { decision, matched, problems, missing, verdicts, flaky, unchecked };
}

/** The quarantined failures as the job summary lists them (design 11.3). */
export function summaryList(matched: readonly ReportedFailure[]): string {
  const names = matched.slice(0, LISTED).map((f) => `- ${inMarkdown([testName(f.id)])}`);
  if (matched.length > LISTED) names.push(`- and ${matched.length - LISTED} more`);
  return names.join('\n');
}

/** Each failure and why it is or is not excused, and each problem outside a test. */
export function failureLines(
  { matched, problems, missing, verdicts, unchecked }: Judged,
  read: ReadReports | null,
  /** Ids that the working tree would excuse, to explain why they stay red. */
  unmerged: ReadonlySet<string> | null,
): Span[][] {
  const lines: Span[][] = [];
  for (const { report, suite, declared, shown } of missing.slice(0, 10)) {
    lines.push([
      { name: report },
      ` declares ${declared} failures and errors `,
      ...(suite === null ? ['at its top'] : ['in the suite ', { name: suite }]),
      ` and shows ${shown}, so a failure is missing from the report. Quarantine does not apply`,
    ]);
  }
  if (missing.length > 10) lines.push([`and ${missing.length - 10} more such suites`]);
  if (unchecked) {
    lines.push(['fail-on-new-flaky was not checked, because quarantine could not be read']);
  }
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
  return lines;
}
