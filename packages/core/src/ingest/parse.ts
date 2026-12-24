// All report files of one job give one result, design 2.1 and 1.5.
import { fingerprint } from '../analyze/fingerprint.js';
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
  Missing,
  ParsedJob,
  ParseOptions,
  ReportSource,
  RunProblem,
  TestResult,
  Warning,
} from './model.js';
import {
  compare,
  cutLong,
  keyOf,
  type NormalizeOptions,
  nestSuite,
  normalizePart,
  normalizePath,
  type TestId,
} from './normalize.js';
import { type RawResult, type RawSuite, readReport, type Signs, type TextBudget } from './xml.js';

export const DEFAULT_LIMITS: Limits = {
  maxFileBytes: 512 * 2 ** 20,
  maxDepth: 100,
  maxAttributeLength: 2 ** 20,
  maxMessageLength: 2 ** 16,
  maxTests: 1_000_000,
  maxIdLength: 1000,
  maxResults: 1000,
  maxAttributes: 1000,
  maxTotalTextLength: 32 * 2 ** 20,
};

interface FileResult {
  dialect: Dialect;
  reason: string;
  /** Entries by lookup key, in document order. */
  entries: Map<string, [Entry, ...Entry[]]>;
  problems: RunProblem[];
  warnings: Warning[];
  missing: Missing[];
  /** What counts against `maxTests`: test cases, further results of one, entries outside any. */
  tests: number;
  /** Entries that are not tests and have no failure (design 3.6). */
  notTests: number;
}

const compareIds = (a: TestId, b: TestId): number =>
  compare(a.suite, b.suite) || compare(a.classname, b.classname) || compare(a.name, b.name);

async function readFile(
  source: ReportSource,
  options: ParseOptions,
  limits: Limits,
  testsBefore: number,
  budget: TextBudget,
): Promise<FileResult> {
  let tests = 0;
  const entries: FileResult['entries'] = new Map();
  const problems: RunProblem[] = [];
  const warnings: Warning[] = [];
  let notTests = 0;
  let unknownKind = 0; // entries that no row of design 3.6 names
  // Vitest writes a failed hook after every test of its file, so a failed entry is surely a test if a
  // clean one follows it.
  let unsure: Entry[] = [];
  const surelyTests = new Set<Entry>();
  let choice: { dialect: Dialect; reason: string } | undefined;
  const choose = (signs: Signs) => {
    choice ??= chooseDialect(signs, options.dialect);
    return choice;
  };

  const nameOptions: NormalizeOptions = {
    maxLength: limits.maxIdLength,
    ...(options.checkoutDir === undefined ? {} : { checkoutDir: options.checkoutDir }),
    ...(options.rules === undefined ? {} : { rules: options.rules }),
  };
  // A suite name can be long and have many tests below it, so each one is normalized once.
  const own = new WeakMap<RawSuite, string>();
  const chains = new WeakMap<RawSuite, string>();
  const shared = new WeakMap<RawSuite, string>();
  const once = (cache: WeakMap<RawSuite, string>, suite: RawSuite, make: () => string): string => {
    let text = cache.get(suite);
    if (text === undefined) {
      text = make();
      cache.set(suite, text);
    }
    return text;
  };
  const ownName = (suite: RawSuite): string =>
    once(own, suite, () => normalizePart(suite.name, false, nameOptions));
  /** All enclosing suites, outermost first. */
  const chain = (suites: RawSuite[]): string => {
    let text: string | undefined;
    for (const suite of suites) {
      const parent = text;
      text = once(chains, suite, () =>
        parent === undefined ? ownName(suite) : nestSuite(parent, ownName(suite), nameOptions),
      );
    }
    return text ?? '';
  };
  const count = (added: number): void => {
    tests += added;
    if (testsBefore + tests > limits.maxTests) {
      throw new ReportError(
        source.name,
        `has more than ${limits.maxTests.toLocaleString('en-US')} tests, so it was rejected; split the job or raise max-tests`,
      );
    }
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

  const { signs, notes, short } = await readReport(source, limits, budget, {
    stray(result, suites) {
      count(1);
      const inner = suites.at(-1);
      if (result.tag === 'skipped') unknownKind++;
      else problem(result, chain(suites), inner ? ownName(inner) : '');
    },
    testcase(testcase, signs) {
      count(testcase.results.length || 1);
      const { dialect } = choose(signs);
      const inner = testcase.suites.at(-1);
      if (isRunProblem(dialect, testcase)) {
        const result = testcase.results.find((r) => r.tag === 'failure' || r.tag === 'error');
        if (result) {
          const name = normalizePart(testcase.name, false, nameOptions);
          problem(result, chain(testcase.suites), name);
        } else notTests++;
        return;
      }
      const identity = identify(dialect, testcase);
      const part = (key: keyof TestId, raw: string) =>
        normalizePart(raw, identity.paths.includes(key), nameOptions);
      const raw = identity.id.suite;
      const suiteText = (): string => {
        if (raw === null) return chain(testcase.suites);
        if (!identity.shared || !inner) return part('suite', raw);
        return once(shared, inner, () => part('suite', raw));
      };
      const id = {
        suite: suiteText(),
        classname: part('classname', identity.id.classname),
        name: part('name', identity.id.name),
      };
      const { attempts, reported, warning } = readAttempts(testcase);
      if (warning) warnings.push({ report: source.name, message: `${id.name}: ${warning}` });
      const { onFailure, checkoutDir } = options;
      if (onFailure) {
        for (const attempt of attempts) {
          if (!('failure' in attempt)) continue;
          const print = fingerprint(attempt.failure, {
            testName: id.name,
            ...(checkoutDir === undefined ? {} : { checkoutDir }),
          });
          onFailure(attempt.failure, print);
          attempt.failure = { type: '', message: '', body: '', fingerprint: print };
        }
      }
      const file =
        identity.file === null
          ? null
          : cutLong(normalizePath(identity.file, options.checkoutDir), limits.maxIdLength);
      const suite = testcase.suites.at(-1)?.seq ?? -1;
      const entry: Entry = { id, file, attempts, reported, suite };
      if (dialect === 'vitest') {
        if (unsure[0]?.suite !== suite) unsure = [];
        if (testcase.results.every((r) => r.tag === 'skipped')) {
          for (const earlier of unsure) surelyTests.add(earlier);
          unsure = [];
        } else unsure.push(entry);
      }
      const key = keyOf(id);
      const same = entries.get(key);
      if (same) same.push(entry);
      else entries.set(key, [entry]);
    },
  });
  if (unknownKind > 0) {
    const what = unknownKind === 1 ? 'entry' : 'entries';
    notes.push(`ignored ${unknownKind.toLocaleString('en-US')} ${what} of an unknown kind`);
  }
  for (const message of notes) warnings.push({ report: source.name, message });
  const { dialect, reason } = choose(signs);
  if (dialect === 'vitest' && options.unclearVitestEntry !== 'failed-test') {
    moveBlockHooks(source.name, entries, problems, surelyTests);
  }
  const missing = short.map((suite) => ({ report: source.name, ...suite }));
  return { dialect, reason, entries, problems, warnings, missing, tests, notTests };
}

function moveBlockHooks(
  report: string,
  entries: FileResult['entries'],
  problems: RunProblem[],
  surelyTests: Set<Entry>,
): void {
  const hook = (entry: Entry): boolean => {
    const { outcome } = entry.attempts[0];
    return !surelyTests.has(entry) && (outcome === 'failed' || outcome === 'error');
  };
  const isBlock = findBlockNames(
    Array.from(entries.values(), ([e]) => e.id),
    Array.from(entries.values()).flatMap((same) => (same.some(hook) ? [same[0].id] : [])),
  );
  for (const [key, same] of entries) {
    const { id } = same[0];
    if (!isBlock(id)) continue;
    // The same name can be a hook of several projects, or a test that ran.
    const tests: Entry[] = [];
    for (const entry of same) {
      const [first] = entry.attempts;
      if (hook(entry) && 'failure' in first) {
        const { outcome, failure } = first;
        problems.push({ report, suite: id.suite, name: id.name, outcome, failure });
      } else {
        tests.push(entry);
      }
    }
    const [kept, ...rest] = tests;
    if (kept) entries.set(key, [kept, ...rest]);
    else entries.delete(key);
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

/**
 * The same id in a second report is never a retry. `a` is added to, not copied, so that one id in
 * many reports costs linear time.
 */
function addAmbiguous(a: TestResult, b: TestResult): TestResult {
  const files = (t: TestResult) => (t.kind === 'ambiguous' ? t.files : t.file ? [t.file] : []);
  const results = (t: TestResult) => (t.kind === 'ambiguous' ? t.results : t.attempts);
  const sum: TestResult =
    a.kind === 'ambiguous'
      ? a
      : { kind: 'ambiguous', id: a.id, files: files(a), results: [...a.attempts] };
  // One by one: spreading a long array into `push` overflows the stack.
  for (const file of files(b)) sum.files.push(file);
  for (const result of results(b)) sum.results.push(result);
  return sum;
}

export async function parseJUnit(
  sources: Iterable<ReportSource>,
  options: ParseOptions = {},
): Promise<ParsedJob> {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const tests = new Map<string, TestResult>();
  const job: ParsedJob = {
    tests: [],
    problems: [],
    notTests: 0,
    reports: [],
    warnings: [],
    rejected: [],
    missing: [],
  };

  let testsRead = 0;
  const budget: TextBudget = { left: limits.maxTotalTextLength };

  for (const source of sources) {
    let file: FileResult;
    const textLeft = budget.left;
    try {
      file = await readFile(source, options, limits, testsRead, budget);
    } catch (error) {
      if (!(error instanceof ReportError)) throw error;
      job.rejected.push(error);
      budget.left = textLeft; // nothing of it is kept
      continue;
    }
    testsRead += file.tests;
    job.notTests += file.notTests;
    job.reports.push({ report: source.name, dialect: file.dialect, reason: file.reason });
    // One by one: spreading a long array into `push` overflows the stack.
    for (const problem of file.problems) job.problems.push(problem);
    for (const warning of file.warnings) job.warnings.push(warning);
    job.missing.push(...file.missing.slice(0, 100 - job.missing.length));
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
