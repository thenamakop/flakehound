// `flakehound doctor`: why there is no answer yet, or why a name or a setting causes trouble
// (design 1.6, 3.3, 8.6, 8.8 and 9.6). It reads, and writes nothing.
import { parseArgs } from 'node:util';
import { createContext, Script } from 'node:vm';
import {
  analyze,
  type History,
  type NormalizeRule,
  type ParsedJob,
  readSettings,
  runsNeeded,
  type Span,
  type UnstableName,
} from '@flakehound/core';
import { COMMON, DIALECTS, FORMATS, numberOf, oneOf } from './common.js';
import { asText, emit, emitJson, inMarkdown, inTerminal } from './output.js';
import { CONFIG_PATH, loadConfig, loadHistory, NO_CONFIG, projectRoot } from './project.js';
import { findReports, readReports, shownName } from './reports.js';

/** A rule that takes longer on one name makes a job of 10,000 tests take minutes. */
const SLOW_MS = 20;
const GIVE_UP_MS = 200;
const NAME_LENGTH = 1000;

/** Long names of the kinds on which a careless pattern tries again and again. */
const SAMPLES = ['a', '1', 'a1', 'ab ', 'x-_./:', 'a.b(c)[d] '].map(
  (part) => `${part.repeat(NAME_LENGTH).slice(0, NAME_LENGTH - 1)}!`,
);

/** The longest time that the rule took on one of the names, or null when it was stopped. */
function slowest(rule: NormalizeRule, names: readonly string[]): number | null {
  const context = createContext({ ...rule });
  const script = new Script('name.replace(pattern, replace)');
  let worst = 0;
  for (const name of names) {
    context.name = name;
    const began = performance.now();
    try {
      // The only way to end a match that would run for hours.
      script.runInContext(context, { timeout: GIVE_UP_MS });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') return null;
      throw error;
    }
    worst = Math.max(worst, performance.now() - began);
  }
  return worst;
}

/**
 * pytest-rerunfailures writes one entry for each rerun, with nothing in it, and the result in the
 * last one. The id then reads as ambiguous (design 3.3).
 */
const rerunRepeats = ({ reports, tests }: ParsedJob): number =>
  reports.some((report) => report.dialect === 'pytest')
    ? tests.filter(
        (test) =>
          test.kind === 'ambiguous' &&
          test.results.length > 1 &&
          test.results.slice(0, -1).every((result) => result.outcome === 'passed'),
      ).length
    : 0;

const jobName = (history: History): string => history.jobKey.job ?? 'a local run';

/** On GitHub only: the command line knows no job name anywhere else (design 8.8). */
function renamed(histories: readonly History[]): Span[] | null {
  const { GITHUB_ACTIONS, GITHUB_JOB: job, GITHUB_WORKFLOW: workflow } = process.env;
  if (GITHUB_ACTIONS !== 'true' || !job) return null;
  const same = histories.filter((h) => h.jobKey.workflow === (workflow ?? null));
  const [other] = same;
  if (!other || same.some((h) => h.jobKey.job === job)) return null;
  return [
    "no history for job '",
    { name: job },
    "'; the workflow has history for '",
    { name: jobName(other) },
    "'. Was the job renamed, or a matrix value changed?",
  ];
}

export async function doctorCommand(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...COMMON,
      history: { type: 'string', multiple: true },
      dialect: { type: 'string' },
      'max-tests': { type: 'string' },
      out: { type: 'string' },
    },
  });
  const format = oneOf(values.format, FORMATS, '--format') ?? 'table';
  const dialect = oneOf(values.dialect, DIALECTS, '--dialect');
  const maxTests = numberOf(values['max-tests'], '--max-tests', { whole: true });
  const root = projectRoot();
  const settings = readSettings();
  const lines: Span[][] = [[`Node ${process.version}`]];
  let damaged = false;
  const fault = (line: Span[]) => {
    damaged = true;
    lines.push(line);
  };

  const { config, error } = loadConfig(root);
  if (error) fault(['config: ', { name: error }, '; nothing of it is used']);
  else if (config === NO_CONFIG) lines.push([`no ${CONFIG_PATH}`]);
  else {
    const { rules, aliases } = config;
    lines.push([`${CONFIG_PATH}: ${rules.length} name rules, ${aliases.length} aliases`]);
  }

  // The patterns are timed before any report is read with them, so that a slow one can't hang.
  let slow = false;
  config.rules.forEach((rule, at) => {
    const ms = slowest(rule, SAMPLES);
    slow ||= ms === null || ms > SLOW_MS;
    const took = ms === null ? `slow: stopped after ${GIVE_UP_MS} ms` : `${ms.toFixed(1)} ms`;
    lines.push([
      `identity.normalize[${at}] `,
      { name: rule.pattern.source },
      ms !== null && ms > SLOW_MS ? `: slow: ${took}` : `: ${took}`,
      ` on a name of ${NAME_LENGTH.toLocaleString('en-US')} characters`,
    ]);
  });

  const files = new Set<string>();
  for (const pattern of positionals) {
    const found = findReports([pattern]);
    for (const file of found) files.add(file);
    const count = found.length === 1 ? '1 file' : `${found.length} files`;
    if (found.length === 0) fault([{ name: pattern }, ' matches no file']);
    else lines.push([{ name: pattern }, ` matches ${count}`]);
  }
  const rules = slow ? [] : config.rules;
  if (slow && files.size > 0) {
    lines.push(['the reports are read without identity.normalize, because a pattern is slow']);
  }
  for (const file of files) {
    const name = { name: shownName(file) };
    const { job } = await readReports([file], { dialect, maxTests, checkoutDir: root, rules });
    const [rejected] = job.rejected;
    const [report] = job.reports;
    if (rejected) fault([name, ': rejected: ', { name: rejected.message }]);
    if (!report) continue;
    lines.push([
      name,
      `: ${report.dialect} (${report.reason}), ${job.tests.length} tests`,
      job.problems.length > 0 ? `, ${job.problems.length} problems outside any test` : '',
    ]);
    const repeats = rerunRepeats(job);
    if (repeats > 0) {
      lines.push([
        name,
        `: ${repeats} tests are repeated as pytest-rerunfailures writes them, which hides the earlier failures; get evidence from job re-runs or \`flakehound rerun\``,
      ]);
    }
  }

  const needed = runsNeeded(settings.failureRate, settings.confidence);
  const histories: History[] = [];
  const unstable: UnstableName[] = [];
  for (const path of values.history ?? []) {
    const stored = loadHistory(path, config.generation);
    if (stored.problem) {
      // A history of an older generation is left out on purpose (design 8.3).
      const line: Span[] = ['history not used: ', { name: stored.problem }];
      if (stored.writable) lines.push(line);
      else fault(line);
      continue;
    }
    const { history } = stored;
    if (!history) {
      lines.push(['no history yet at ', { name: path }]);
      continue;
    }
    histories.push(history);
    const runs = new Set(history.records.map((record) => record.key.runId)).size;
    lines.push([{ name: path }, `: ${runs} runs of `, { name: jobName(history) }]);
    if (runs < needed) {
      lines.push([
        history.cutoff === null
          ? `history holds ${runs} of the ${needed} runs that "stable" needs`
          : `history holds ${runs} of the ${needed} runs that "stable" needs because of the size limit; raise history-max-size`,
      ]);
    }
    unstable.push(...analyze(history, { aliases: config.aliases, settings }).unstableNames);
  }
  const moved = renamed(histories);
  if (moved) lines.push(moved);
  if (histories.length === 0) {
    lines.push(['give --history <file> to look for names that change on every run']);
  }
  for (const { family, ids, samples, suggestion } of unstable) {
    const some = samples.flatMap((name, at): Span[] => (at > 0 ? [', ', { name }] : [{ name }]));
    lines.push(['unstable name: ', { name: family }, `, ${ids} ids, such as `, ...some]);
    if (suggestion) {
      lines.push(['    add to identity.normalize: ', { name: JSON.stringify(suggestion) }]);
    }
  }
  lines.push(["retries hidden by Vitest, Jest or pytest can't be detected from a report"]);

  if (format === 'json') {
    const messages = lines.map(asText);
    emitJson({ ok: !damaged, messages, unstableNames: unstable }, values.out);
  } else {
    const render = format === 'md' ? inMarkdown : inTerminal;
    const end = format === 'md' ? '  ' : '';
    emit(lines.map((spans) => `${render(spans)}${end}\n`).join(''), values.out);
  }
  return damaged ? 3 : 0;
}
