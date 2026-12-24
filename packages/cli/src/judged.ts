// What `analyze` and `report` have in common: report files, a history file or both, judged.
import {
  aliasMap,
  analyze,
  type NewRecord,
  type Report,
  readSettings,
  type Shown,
} from '@flakeverdict/core';
import {
  emptyHistory,
  findReports,
  InputError,
  loadConfig,
  loadHistory,
  localJobKey,
  localRecord,
  missingFiles,
  projectRoot,
  type ReadReports,
  readerWarnings,
  readReports,
  shownName,
  shownWith,
  UsageError,
} from '@flakeverdict/node';
import { DIALECTS, numberOf, oneOf } from './common.js';
import { note } from './output.js';

export interface JudgeValues {
  history?: string | undefined;
  sha?: string | undefined;
  dialect?: string | undefined;
  'max-tests'?: string | undefined;
}

export async function judge(positionals: readonly string[], values: JudgeValues) {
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

  const missing = missingFiles(positionals);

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
  return {
    root,
    config,
    settings,
    base,
    stored,
    record,
    complete,
    rejected: read?.job.rejected.length ?? 0,
    report,
    /** Added to the report's own warnings, also by the caller. */
    warnings,
    /** The report with every warning, and what is shown beside it. */
    shown(): Shown & { report: Report } {
      return {
        report: { ...report, warnings: [...report.warnings, ...warnings] },
        ...(read && display ? shownWith(read, display, aliasMap(config.aliases)) : {}),
      };
    },
  };
}
