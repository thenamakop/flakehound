// `flakehound rerun`: run the test command until each selected test is decided (design 5.5).
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  aliasMap,
  analyze,
  codeSpan,
  cutText,
  forTerminal,
  type History,
  isFailure,
  keyOf,
  type NewRecord,
  type ParsedJob,
  type RerunState,
  readSettings,
  rerunBudget,
  rerunState,
  runsNeeded,
  type Settings,
  shortId,
  testName,
  toRecord,
  upperLimit,
} from '@flakehound/core';
import { COMMON, DIALECTS, FORMATS, numberOf, oneOf } from './common.js';
import { InputError, UsageError } from './errors.js';
import { emit, emitJson, note, noteCommandOutput } from './output.js';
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
} from './project.js';
import { findReports, readReports } from './reports.js';
import { couldNotStart, type Finished, type Running, run } from './run.js';

export const HISTORY_PATH = '.flakehound/rerun-history.jsonl';
const MAX_TIME = '30m';
/** The longest delay that a Node timer takes. */
const LONGEST_TIMER = 2 ** 31 - 1;

const UNITS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

/** `90`, `90s`, `5m`, `1.5h`: a number without a unit is in seconds. */
export function durationOf(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const [, number, unit] = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(value) ?? [];
  const ms = Number(number) * (UNITS[unit ?? 's'] as number);
  if (ms > 0) return ms;
  throw new UsageError(`${flag} must be a time such as 90s, 5m or 1h`);
}

export function spoken(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
};

export interface Decision {
  id: string;
  passes: number;
  failures: number;
  /** The first run of this call in which it failed. */
  failedOnRun: number | null;
  budget: number;
  state: RerunState;
}

/** What this run says about each test: a pass, a failure or, after a retry, both. */
function observe(job: ParsedJob, current: (id: string) => string) {
  const seen = new Map<string, { passed: boolean; failed: boolean }>();
  const ambiguous = new Set<string>();
  for (const test of job.tests) {
    const id = current(keyOf(test.id));
    // Two entries under one id could be two tests (design 1.5).
    if (test.kind === 'ambiguous' || seen.has(id)) ambiguous.add(id);
    if (test.kind !== 'single') continue;
    const passed = test.attempts.some((a) => a.outcome === 'passed');
    const failed = test.attempts.some(isFailure);
    if (passed || failed) seen.set(id, { passed, failed });
  }
  return { seen, ambiguous };
}

export interface Summary {
  runs: number;
  elapsedMs: number;
  stopped: 'decided' | 'max-runs' | 'max-time' | 'interrupted';
  timedOut: number[];
  tests: Decision[];
  /** Selected ids that two results share, so that neither can be judged. */
  notJudged: string[];
  /** The median of the finished runs. */
  runMs: number;
}

const counted = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

/** How many tests of one result the summary lists before the rest are counted. */
const LISTED = 20;
const LONGEST_NAME = 1000;

function explain(one: Decision, runMs: number, settings: Settings): string[] {
  const { confidence, rerunPassRate } = settings;
  const sure = `at ${Number((confidence * 100).toFixed(2))}% confidence`;
  if (one.state === 'flaky') return [`passed and failed: failed on run ${one.failedOnRun}`];
  if (one.state === 'fails-every-time') return [`failed all ${one.failures} runs`];
  const none = `no failure in ${one.passes} runs: fails less than ${percent(upperLimit(one.passes, confidence))} of the time here, ${sure}`;
  if (one.state === 'not-reproduced') return [none];
  const needed =
    one.failures > 0
      ? runsNeeded(rerunPassRate, confidence) - one.failures
      : one.budget - one.passes;
  const more = `to finish: ${needed} more runs, about ${spoken(needed * runMs)}`;
  if (one.failures > 0) return [`failed all ${one.failures} runs so far`, more];
  return [one.passes === 0 ? 'no run gave a result for it' : none, more];
}

const LABELS: Record<RerunState, string> = {
  flaky: 'flaky',
  'fails-every-time': 'fails every time here',
  undecided: 'undecided',
  'not-reproduced': 'not reproduced here',
};

function written(summary: Summary, settings: Settings, markdown: boolean): string {
  const open = summary.tests.filter((t) => t.state === 'undecided').length;
  const why = {
    decided: '',
    'max-runs': ', at --max-runs',
    'max-time': ', at --max-time',
    interrupted: ', stopped by you',
  }[summary.stopped];
  const lines = [
    `${counted(summary.tests.length - open, 'test')} decided, ${open} undecided after ${counted(summary.runs, 'run')} in ${spoken(summary.elapsedMs)}${why}`,
  ];
  if (summary.timedOut.length > 0) lines.push(`timed out: run ${summary.timedOut.join(', ')}`);
  const bullet = markdown ? '- ' : '  ';
  const detail = markdown ? '  - ' : '    ';
  const name = (id: string) => {
    const { text } = cutText(testName(id).name, LONGEST_NAME);
    return `${markdown ? codeSpan(text) : forTerminal(text)} (${shortId(id)})`;
  };
  for (const [state, label] of Object.entries(LABELS)) {
    const tests = summary.tests.filter((t) => t.state === state);
    // Thousands of tests that simply passed are one line.
    if (state === 'not-reproduced' && tests.length > LISTED) {
      lines.push(`${bullet}${tests.length} tests not reproduced here`);
      continue;
    }
    for (const one of tests.slice(0, LISTED)) {
      lines.push(`${bullet}${label}: ${name(one.id)}`);
      for (const line of explain(one, summary.runMs, settings)) lines.push(`${detail}${line}`);
    }
    if (tests.length > LISTED) lines.push(`  and ${tests.length - LISTED} more ${label}`);
  }
  const { notJudged } = summary;
  for (const id of notJudged.slice(0, LISTED)) {
    lines.push(`${bullet}not judged: ${name(id)}`);
    lines.push(`${detail}two results share this id, so they can't be told apart`);
  }
  if (notJudged.length > LISTED) lines.push(`  and ${notJudged.length - LISTED} more not judged`);
  return `${lines.join('\n')}\n`;
}

const asJson = (summary: Summary) => ({
  schemaVersion: 1,
  ...summary,
  tests: summary.tests.map((t) => ({
    ...t,
    id: JSON.parse(t.id) as string[],
    shortId: shortId(t.id),
  })),
  notJudged: summary.notJudged.map((id) => ({
    id: JSON.parse(id) as string[],
    shortId: shortId(id),
  })),
});

const changed = (path: string): number => statSync(path).mtimeMs;

export async function rerunCommand(args: string[]): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      ...COMMON,
      cmd: { type: 'string' },
      junit: { type: 'string', multiple: true },
      test: { type: 'string', multiple: true },
      'max-runs': { type: 'string' },
      'max-time': { type: 'string', default: MAX_TIME },
      timeout: { type: 'string' },
      confidence: { type: 'string' },
      'assumed-rate': { type: 'string' },
      shell: { type: 'string' },
      history: { type: 'string' },
      sha: { type: 'string' },
      dialect: { type: 'string' },
      out: { type: 'string' },
    },
  });
  const { cmd, junit } = values;
  if (!cmd || !junit) throw new UsageError('rerun needs --cmd and --junit');
  const format = oneOf(values.format, FORMATS, '--format') ?? 'table';
  const dialect = oneOf(values.dialect, DIALECTS, '--dialect');
  const maxRuns = numberOf(values['max-runs'], '--max-runs', { whole: true });
  const maxTime = durationOf(values['max-time'], '--max-time') as number;
  const timeout = durationOf(values.timeout, '--timeout');
  const confidence = numberOf(values.confidence, '--confidence', { most: 1 });
  const failureRate = numberOf(values['assumed-rate'], '--assumed-rate', { most: 1 });
  const commit = commitOf(values.sha);
  const settings = readSettings({
    ...(confidence === undefined ? {} : { confidence }),
    ...(failureRate === undefined ? {} : { failureRate }),
  });

  const root = projectRoot();
  const { config, error: configError } = loadConfig(root);
  if (configError) throw new InputError(configError);
  const current = aliasMap(config.aliases);
  const historyPath = values.history ?? join(root, HISTORY_PATH);
  const stored = loadHistory(historyPath, config.generation);
  if (stored.problem) note(`history not used: ${stored.problem}`);
  const history: History = stored.history ?? emptyHistory(localJobKey(), config.generation);
  const past = analyze(history, { aliases: config.aliases, settings });
  const known = new Map(past.tests.map((t) => [t.id, t]));
  const suspects = past.tests.filter((t) => t.status === 'suspect').map((t) => t.id);
  const listed = new Set([...history.lists.values()].flat().map(current));
  const wanted = new Set(values.test ?? []);

  const decisions = new Map<string, Decision>();
  const select = (id: string) => {
    const test = known.get(id);
    const budget = rerunBudget(
      test?.failures ?? 0,
      test ? test.passes + test.failures : 0,
      settings,
    );
    decisions.set(id, {
      id,
      passes: 0,
      failures: 0,
      failedOnRun: null,
      budget,
      state: 'undecided',
    });
  };
  const largestBudget = () =>
    Math.max(1, ...[...decisions.values()].map((decision) => decision.budget));
  // A test that only fails needs this many runs, whatever its budget is.
  const toSeeAPass = runsNeeded(settings.rerunPassRate, settings.confidence);
  const lastRun = (): number =>
    maxRuns ??
    (decisions.size > 0 ? Math.max(largestBudget(), toSeeAPass) : rerunBudget(0, 0, settings));
  /** The time per run that the last estimate was made from. */
  let estimated = 0;

  const changes = localChanges();
  const notJudged: string[] = [];
  const callId = `rerun-${randomUUID()}`;
  const runDirs = mkdtempSync(join(tmpdir(), 'flakehound-rerun-'));
  const records: NewRecord[] = [];
  const times: number[] = [];
  const timedOut: number[] = [];
  // Times are measured with `performance.now()`: the wall clock can be set back during a call.
  const began = performance.now();
  let started = 0;
  let stopped: Summary['stopped'] = 'decided';
  let running: Running | null = null;
  let interrupted = false;
  const stop = () => {
    // A second signal does not wait for anything.
    if (interrupted) process.exit(130);
    interrupted = true;
    running?.kill();
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;
  for (const signal of signals) process.on(signal, stop);

  try {
    for (let index = 1; ; index++) {
      const all = [...decisions.values()];
      if (all.length > 0 && all.every((d) => d.state !== 'undecided')) break;
      if (index > lastRun()) {
        stopped = 'max-runs';
        break;
      }
      const left = began + maxTime - performance.now();
      // No run is started that is not expected to finish in time.
      if (left <= 0 || (times.length > 0 && median(times) > left)) {
        stopped = 'max-time';
        break;
      }

      const runDir = join(runDirs, `run-${index}`);
      // Not every tool makes the folders above its report.
      mkdirSync(runDir);
      const fill = (text: string) =>
        text.replaceAll('{runDir}', () => runDir).replaceAll('{runIndex}', String(index));
      const command = fill(cmd);
      const patterns = junit.map(fill);
      // A report that an earlier run left must not count again.
      const before = new Map(findReports(patterns).map((f) => [f, changed(f)]));
      const startedAt = new Date();
      const startedOn = performance.now();
      running = run(command, {
        shell: values.shell,
        output: 'keep',
        env: {
          FLAKEHOUND_RUN_INDEX: String(index),
          FLAKEHOUND_RUN_DIR: runDir,
        },
      });
      started = index;
      let cutOff: 'timeout' | 'max-time' | null = null;
      const limit = Math.min(timeout ?? left, left);
      const timer = setTimeout(
        () => {
          cutOff = timeout !== undefined && timeout <= left ? 'timeout' : 'max-time';
          running?.kill();
        },
        Math.min(limit, LONGEST_TIMER),
      );
      const finished: Finished = await running.done;
      clearTimeout(timer);
      running = null;
      // Ctrl+C on Windows reaches the command too, and it can end before the signal gets here.
      await new Promise((resolve) => setTimeout(resolve, 50));
      const took = Math.round(performance.now() - startedOn);
      if (interrupted) {
        stopped = 'interrupted';
        break;
      }
      // Set by the timer, which the type checker does not follow.
      const ended = cutOff as 'timeout' | 'max-time' | null;
      if (ended === 'max-time') {
        stopped = 'max-time';
        break;
      }
      if (ended === 'timeout') {
        // The report can't show which test was stuck, so nothing of the run counts.
        note(`run ${index} timed out`);
        timedOut.push(index);
        continue;
      }
      times.push(took);

      const files = findReports(patterns).filter((f) => before.get(f) !== changed(f));
      if (files.length === 0) {
        if (finished.output) noteCommandOutput(finished.output);
        if (couldNotStart(command, finished)) {
          const why = finished.error ?? `${command} (exit ${finished.code})`;
          throw new UsageError(`the command could not be started: ${why}`);
        }
        throw new InputError(`run ${index} wrote no report to ${patterns.join(' ')}`);
      }
      const { job } = await readReports(files, {
        dialect,
        checkoutDir: root,
        rules: config.rules,
      });
      const [rejected] = job.rejected;
      if (rejected) throw new InputError(rejected.message);
      if (job.tests.length === 0) {
        throw new InputError(`run ${index} wrote no test results to ${patterns.join(' ')}`);
      }
      records.push(
        toRecord(
          job,
          {
            recordId: `${callId}-${index}`,
            key: { runId: callId, runAttempt: index, jobKey: history.jobKey, shard: null },
            source: 'local',
            commit,
            localChanges: changes,
            platform,
            drift: { runnerImage: process.env.ImageVersion ?? null, fingerprint: null },
            startedAt: startedAt.toISOString(),
            jobDurationMs: took,
            repositoryRules: config.rulesHash,
          },
          root,
        ),
      );

      const { seen, ambiguous } = observe(job, current);
      if (decisions.size === 0) {
        const ids = new Set([...seen.keys(), ...ambiguous, ...listed]);
        const found = new Set([...ids].map(shortId));
        const unknown = [...wanted].filter((w) => !found.has(w));
        if (unknown.length > 0) throw new UsageError(`no test has the id ${unknown.join(', ')}`);
        // The tests named, else the suspects in history, else every test.
        const chosen =
          wanted.size > 0
            ? [...ids].filter((id) => wanted.has(shortId(id)))
            : suspects.length > 0
              ? suspects
              : [...new Set([...seen.keys(), ...ambiguous])];
        for (const id of chosen) {
          if (ambiguous.has(id)) notJudged.push(id);
          else select(id);
        }
        if (decisions.size === 0) {
          if (notJudged.length > 0) break;
          throw new InputError('no selected test has a result that can be judged');
        }
      }
      for (const decision of decisions.values()) {
        const result = seen.get(decision.id);
        if (!result || decision.state !== 'undecided' || ambiguous.has(decision.id)) continue;
        if (result.passed) decision.passes++;
        if (result.failed) {
          decision.failures++;
          decision.failedOnRun ??= index;
        }
        decision.state = rerunState(decision.passes, decision.failures, decision.budget, settings);
        if (decision.state === 'flaky' && !values.quiet) {
          note(`run ${index}: ${testName(decision.id).name} is flaky`);
        }
      }

      // The first run is often the slowest, so a new estimate is given when the median moves.
      const each = median(times);
      const moved = times.length >= 3 && Math.abs(each - estimated) > estimated / 4;
      if (!values.quiet && (times.length === 1 || moved)) {
        estimated = each;
        const budget = maxRuns ?? largestBudget();
        note(
          `about ${spoken(each)} per run; the full budget of ${budget} runs would take about ${spoken(budget * each)}`,
        );
        if (budget * each > maxTime) {
          const fit = Math.floor(maxTime / each);
          note(`--max-time is ${spoken(maxTime)}, so about ${fit} runs will fit`);
        }
      }
    }
  } finally {
    running?.kill();
    for (const signal of signals) process.off(signal, stop);
    try {
      rmSync(runDirs, { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      // A process that the command left behind can hold it. The results matter more.
      note(`${runDirs} was not removed: ${(error as Error).message}`);
    }
    // Finished runs are kept, however the call ends.
    if (records.length > 0 && stored.writable) {
      const { generation } = config;
      const options = { generation, settings, aliases: config.aliases };
      const { messages, saved } = addToHistory(historyPath, history, records, options);
      for (const message of messages) note(message);
      if (saved && !values.quiet) note(`${records.length} runs saved to ${historyPath}`);
    }
  }

  const summary: Summary = {
    runs: started,
    elapsedMs: Math.round(performance.now() - began),
    stopped,
    timedOut,
    tests: [...decisions.values()],
    notJudged,
    runMs: median(times),
  };
  if (format === 'json') emitJson(asJson(summary), values.out);
  else emit(written(summary, settings, format === 'md'), values.out);
  if (stopped === 'interrupted') return 130;
  // A test that was asked for, by name or as a suspect, and can't be judged is also open.
  const asked = wanted.size > 0 || suspects.length > 0;
  const open =
    (summary.tests.length === 0 && notJudged.length === 0) ||
    summary.tests.some((t) => t.state === 'undecided') ||
    (asked && notJudged.length > 0);
  return open ? 4 : 0;
}
