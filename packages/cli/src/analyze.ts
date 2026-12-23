// `flakehound analyze`: report files, a history file or both, and what they say (design 11.4).
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  aliasMap,
  analyze,
  type History,
  isFailure,
  keyOf,
  type NewRecord,
  type ParsedJob,
  readSettings,
  renderMarkdown,
  renderTerminal,
  type Shown,
  toRecord,
} from '@flakehound/core';
import { COMMON, DIALECTS, FORMATS, numberOf, oneOf } from './common.js';
import { InputError, UsageError } from './errors.js';
import { emit, emitJson, note, paint } from './output.js';
import {
  addToHistory,
  commitOf,
  emptyHistory,
  loadConfig,
  loadHistory,
  localChanges,
  localJobKey,
  platform,
  projectRoot,
  sha256,
} from './project.js';
import { findReports, type ReadReports, readReports, shownName } from './reports.js';

/** The record of these reports, made only from what is in them and the commit: no clock. */
export function localRecord(
  read: ReadReports,
  history: History,
  about: { sha?: string | undefined; rulesHash: string; checkoutDir: string; job?: ParsedJob },
): NewRecord {
  const commit = commitOf(about.sha);
  const startedAt = read.writtenAt.toISOString();
  const id = sha256([read.hash, startedAt, commit?.sha, about.rulesHash].join('\n')).slice(0, 32);
  return toRecord(
    about.job ?? read.job,
    {
      recordId: id,
      key: { runId: id, runAttempt: 1, jobKey: history.jobKey, shard: null },
      source: 'local',
      commit,
      localChanges: localChanges(),
      platform,
      drift: { runnerImage: process.env.ImageVersion ?? null, fingerprint: null },
      startedAt,
      jobDurationMs: null,
      repositoryRules: about.rulesHash,
    },
    about.checkoutDir,
  );
}

/** What the reader has to say about the files, in the words of design 11.4. */
export function readerWarnings(job: ParsedJob, dialectGiven: boolean): string[] {
  const warnings = job.warnings.map((w) => `${w.report}: ${w.message}`);
  const unknown = job.reports.filter((r) => r.dialect === 'generic').map((r) => r.report);
  if (!dialectGiven && unknown.length > 0) {
    const more = unknown.length > 1 ? `, and ${unknown.length - 1} more` : '';
    warnings.push(
      `runner not recognized, using general rules; set dialect to improve this (${unknown[0]}${more})`,
    );
  }
  return warnings;
}

/** What a report shows beside the report object: messages, problems and ambiguous results. */
export function shownWith(
  read: ReadReports,
  record: NewRecord,
  current: (id: string) => string,
): Omit<Shown, 'report'> {
  const messages = new Map<string, string>();
  const { tests } = record.record;
  for (const row of tests.kind === 'none' ? [] : tests.rows) {
    if (row.kind === 'skipped') continue;
    const attempts = row.kind === 'attempts' ? row.attempts : row.outcomes;
    const print = attempts.find(isFailure)?.fingerprint;
    const text = print ? read.messages.get(print) : undefined;
    if (text) messages.set(current(record.list[row.test] as string), text);
  }
  const ambiguous = new Map(
    read.job.tests.flatMap((t) =>
      t.kind === 'ambiguous'
        ? [[current(keyOf(t.id)), { results: t.results.length, files: t.files }] as const]
        : [],
    ),
  );
  const problems = read.job.problems.map(({ suite, name, failure }) => ({
    suite,
    name,
    message:
      failure.fingerprint === undefined
        ? (failure.message || failure.body).slice(0, 4096)
        : (read.messages.get(failure.fingerprint ?? '') ?? ''),
  }));
  const outcomes = read.job.tests.map((t) => (t.kind === 'single' ? t.reported : null));
  const run = {
    tests: outcomes.length,
    failed: read.job.tests.filter((t) =>
      t.kind === 'single' ? isFailure({ outcome: t.reported }) : t.results.some(isFailure),
    ).length,
    skipped: outcomes.filter((o) => o === 'skipped').length,
  };
  return { run, messages, ambiguous, problems };
}

export async function analyzeCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...COMMON,
      history: { type: 'string' },
      sha: { type: 'string' },
      dialect: { type: 'string' },
      'max-tests': { type: 'string' },
      out: { type: 'string' },
    },
  });
  const format = oneOf(values.format, FORMATS, '--format') ?? 'table';
  const dialect = oneOf(values.dialect, DIALECTS, '--dialect');
  const maxTests = numberOf(values['max-tests'], '--max-tests', { whole: true });
  if (positionals.length === 0 && values.history === undefined) {
    throw new UsageError('give report files, or --history <file>');
  }

  const root = projectRoot();
  const { config, error: configError } = loadConfig(root);
  const settings = readSettings();
  const warnings: string[] = [];

  const stored =
    values.history === undefined ? null : loadHistory(values.history, config.generation);
  if (stored?.problem) warnings.push(`history not used: ${stored.problem}`);
  if (positionals.length === 0 && !stored?.history) {
    throw new InputError(stored?.problem ?? `no history at ${values.history}`);
  }
  const base = stored?.history ?? emptyHistory(localJobKey(), config.generation);

  // A file that was named and is not there. A pattern may well match nothing.
  const missing = positionals.filter((p) => !/[*?[{]/.test(p) && !existsSync(p));

  let read: ReadReports | null = null;
  let record: NewRecord | null = null;
  let display: NewRecord | null = null;
  if (positionals.length > 0) {
    const files = findReports(positionals);
    const sought = positionals.join(' ');
    if (files.length === 0) {
      throw new InputError(`no test results found: nothing matches ${sought}`);
    }
    read = await readReports(files, {
      dialect,
      maxTests,
      checkoutDir: root,
      rules: config.rules,
    });
    const { job } = read;
    for (const error of job.rejected) {
      note(error.message);
      warnings.push(error.message);
    }
    if (job.tests.length + job.problems.length + job.rejected.length === 0) {
      const named = files.map(shownName).join(', ');
      throw new InputError(`no test results found in ${named} (looked for ${sought})`);
    }
    for (const path of missing) {
      const message = `no such file: ${path}; this run was not added to history`;
      note(message);
      warnings.push(message);
    }
    const about = {
      sha: values.sha,
      rulesHash: config.rulesHash,
      checkoutDir: root,
    };
    record = localRecord(read, base, about);
    // A rejected file keeps the run out of history, but the other files are still shown.
    display =
      job.rejected.length === 0
        ? record
        : localRecord(read, base, { ...about, job: { ...job, rejected: [] } });
    warnings.push(...readerWarnings(job, dialect !== undefined));
  }

  if (base.records.some((r) => r.idRules.repository !== config.rulesHash)) {
    warnings.push('the name rules changed since some runs; affected tests start a fresh history');
  }
  if (configError) {
    note(configError);
    warnings.push(`${configError}; this run was not added to history`);
  }

  // These reports may be in the history from an earlier call. They are judged, not judged against.
  const runId = record?.record.key.runId;
  const history = { ...base, records: base.records.filter((r) => r.key.runId !== runId) };
  const report = analyze(history, {
    current: display ? [display] : [],
    aliases: config.aliases,
    settings,
  });

  const complete = !configError && missing.length === 0;
  if (values.history !== undefined && record && stored?.writable && complete) {
    const { generation } = config;
    const options = { generation, settings, aliases: config.aliases };
    warnings.push(...addToHistory(values.history, base, [record], options).messages);
  }

  const all = { ...report, warnings: [...report.warnings, ...warnings] };
  const shown: Shown = {
    report: all,
    ...(read && display ? shownWith(read, display, aliasMap(config.aliases)) : {}),
  };
  if (format === 'json') emitJson(all, values.out);
  else if (format === 'md') emit(renderMarkdown(shown), values.out);
  else {
    const color = !values['no-color'] && values.out === undefined;
    emit(renderTerminal(shown, { paint: paint(color) }), values.out);
  }
  return read?.job.rejected.length || !complete ? 3 : 0;
}
