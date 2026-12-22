// All report files of one job give one result, design 2.1 and 1.5.
import { readAttempts } from './attempts.js';
import {
  chooseDialect,
  type Entry,
  findBlockNames,
  identify,
  isRunProblem,
  mergeRepeated,
} from './dialect.js';
import { ReportError } from './errors.js';
import type {
  Dialect,
  Limits,
  ParsedJob,
  ParseOptions,
  ReportSource,
  RunProblem,
  TestResult,
  Warning,
} from './model.js';
import { normalizePath, normalizeTestId, SUITE_SEPARATOR, type TestId } from './normalize.js';
import { type RawResult, type RawSuite, readReport, type Signs } from './xml.js';

export const DEFAULT_LIMITS: Limits = {
  maxFileBytes: 512 * 2 ** 20,
  maxDepth: 100,
  maxAttributeLength: 2 ** 20,
  maxMessageLength: 2 ** 16,
  maxTests: 1_000_000,
  maxIdLength: 1000,
};

interface FileResult {
  dialect: Dialect;
  reason: string;
  /** Entries by lookup key, in document order. */
  entries: Map<string, [Entry, ...Entry[]]>;
  problems: RunProblem[];
  warnings: Warning[];
  /** Test cases in the report, against `maxTests`. */
  tests: number;
}

const keyOf = (id: TestId): string => JSON.stringify([id.suite, id.classname, id.name]);

// Code unit order, so the output never depends on the locale.
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const compareIds = (a: TestId, b: TestId): number =>
  compare(a.suite, b.suite) || compare(a.classname, b.classname) || compare(a.name, b.name);

const suiteName = (suites: RawSuite[]): string => suites.map((s) => s.name).join(SUITE_SEPARATOR);

async function readFile(
  source: ReportSource,
  options: ParseOptions,
  limits: Limits,
  testsBefore: number,
): Promise<FileResult> {
  let tests = 0;
  const entries: FileResult['entries'] = new Map();
  const problems: RunProblem[] = [];
  const warnings: Warning[] = [];
  let choice: { dialect: Dialect; reason: string } | undefined;
  const choose = (signs: Signs) => {
    choice ??= chooseDialect(signs, options.dialect);
    return choice;
  };

  const problem = (result: RawResult, suite: string, name: string): void => {
    const { type, message, body } = result;
    const outcome = result.tag.endsWith('rror') ? 'error' : 'failed';
    problems.push({
      report: source.name,
      suite,
      name,
      outcome,
      failure: { type, message, body },
    });
  };

  const { signs, notes } = await readReport(source, limits, {
    stray(result, suites) {
      if (result.tag !== 'skipped') problem(result, suiteName(suites), suites.at(-1)?.name ?? '');
    },
    testcase(testcase, signs) {
      if (testsBefore + ++tests > limits.maxTests) {
        throw new ReportError(
          source.name,
          `has more than ${limits.maxTests.toLocaleString('en-US')} tests, so it was rejected; split the job or raise max-tests`,
        );
      }
      const { dialect } = choose(signs);
      if (isRunProblem(dialect, testcase)) {
        const result = testcase.results.find((r) => r.tag === 'failure' || r.tag === 'error');
        if (result) problem(result, testcase.suites.at(-1)?.name ?? '', testcase.name);
        return;
      }
      const identity = identify(dialect, testcase);
      const id = normalizeTestId(identity.id, {
        paths: identity.paths,
        maxLength: limits.maxIdLength,
        ...(options.checkoutDir === undefined ? {} : { checkoutDir: options.checkoutDir }),
        ...(options.rules === undefined ? {} : { rules: options.rules }),
      });
      const { attempts, reported, warning } = readAttempts(testcase);
      if (warning) warnings.push({ report: source.name, message: `${id.name}: ${warning}` });
      const file =
        identity.file === null ? null : normalizePath(identity.file, options.checkoutDir);
      const suite = testcase.suites.at(-1)?.seq ?? -1;
      const entry: Entry = { id, file, attempts, reported, suite };
      const key = keyOf(id);
      const same = entries.get(key);
      if (same) same.push(entry);
      else entries.set(key, [entry]);
    },
  });
  for (const message of notes) warnings.push({ report: source.name, message });
  const { dialect, reason } = choose(signs);
  if (dialect === 'vitest') moveBlockHooks(source.name, entries, problems);
  return { dialect, reason, entries, problems, warnings, tests };
}

function moveBlockHooks(
  report: string,
  entries: FileResult['entries'],
  problems: RunProblem[],
): void {
  const isBlock = findBlockNames(Array.from(entries.values(), ([e]) => e.id));
  for (const [key, [{ id, attempts }]] of entries) {
    const [first] = attempts;
    if ((first.outcome !== 'failed' && first.outcome !== 'error') || !isBlock(id)) continue;
    const { outcome, failure } = first;
    problems.push({ report, suite: id.suite, name: id.name, outcome, failure });
    entries.delete(key);
  }
}

const filesOf = (entries: Entry[]): string[] => entries.flatMap((e) => (e.file ? [e.file] : []));

/** One report's entries for one id. */
function combine(dialect: Dialect, entries: [Entry, ...Entry[]]): TestResult {
  const [first] = entries;
  const merged = entries.length === 1 ? first : mergeRepeated(dialect, entries);
  if (merged) {
    const { suite: _, ...test } = merged;
    return { kind: 'single', ...test };
  }
  return {
    kind: 'ambiguous',
    id: first.id,
    files: filesOf(entries),
    results: entries.flatMap((e) => e.attempts),
  };
}

/** The same id in a second report is never a retry. */
function addAmbiguous(a: TestResult, b: TestResult): TestResult {
  const files = (t: TestResult) => (t.kind === 'ambiguous' ? t.files : t.file ? [t.file] : []);
  const results = (t: TestResult) => (t.kind === 'ambiguous' ? t.results : t.attempts);
  return {
    kind: 'ambiguous',
    id: a.id,
    files: [...files(a), ...files(b)],
    results: [...results(a), ...results(b)],
  };
}

export async function parseJUnit(
  sources: Iterable<ReportSource>,
  options: ParseOptions = {},
): Promise<ParsedJob> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const tests = new Map<string, TestResult>();
  const job: ParsedJob = { tests: [], problems: [], reports: [], warnings: [], rejected: [] };

  let testsRead = 0;

  for (const source of sources) {
    let file: FileResult;
    try {
      file = await readFile(source, options, limits, testsRead);
    } catch (error) {
      if (!(error instanceof ReportError)) throw error;
      job.rejected.push(error);
      continue;
    }
    testsRead += file.tests;
    job.reports.push({ report: source.name, dialect: file.dialect, reason: file.reason });
    job.problems.push(...file.problems);
    job.warnings.push(...file.warnings);
    for (const [key, entries] of file.entries) {
      const result = combine(file.dialect, entries);
      const before = tests.get(key);
      tests.set(key, before ? addAmbiguous(before, result) : result);
    }
  }

  job.tests = [...tests.values()]
    .sort((a, b) => compareIds(a.id, b.id))
    .map((t) => (t.kind === 'ambiguous' ? { ...t, files: [...new Set(t.files)].sort() } : t));
  return job;
}
