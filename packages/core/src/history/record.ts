// All reports of one job as one run record, the unit that history stores (design 2.3 to 2.8).
// Everything that needs a clock, a file or a random value is given by the caller.
import { createHash } from 'node:crypto';
import { FINGERPRINT_RULES, fingerprint } from '../analyze/fingerprint.js';
import type { Attempt, Outcome, ParsedJob, TestResult } from '../ingest/model.js';
import { compare, ID_RULES, keyOf } from '../ingest/normalize.js';

export interface JobKey {
  workflow: string | null;
  job: string | null;
  environment: string;
}

export interface RunKey {
  runId: string;
  /** The CI's run attempt, or the iteration of `flakeverdict rerun`. */
  runAttempt: number;
  jobKey: JobKey;
  shard: string | null;
}

export interface StoredAttempt {
  outcome: Outcome;
  fingerprint: string | null;
  durationMs: number | null;
}

/** `test` is a position in the record's test list. */
export type Row =
  | { test: number; kind: 'attempts'; attempts: StoredAttempt[]; reported: Outcome }
  | { test: number; kind: 'skipped' }
  | { test: number; kind: 'ambiguous'; outcomes: StoredAttempt[] };

export type NoResults = 'no-report' | 'empty-report' | 'unreadable-report';

export interface RunRecord {
  v: 1;
  recordId: string;
  key: RunKey;
  source: 'ci' | 'local';
  commit: { sha: string; from: 'checkout' | 'ci-variable' | 'flag' } | null;
  localChanges: { diffHash: string } | null;
  platform: { os: string; arch: string };
  drift: { runnerImage: string | null; fingerprint: string | null };
  startedAt: string;
  jobDurationMs: number | null;
  testTimeMs: number | null;
  /** Entries that are not tests (design 3.6). Only their number is stored. */
  runProblems: number;
  idRules: { builtin: number; repository: string };
  fingerprintRules: number;
  tests: { kind: 'reported'; testList: string; rows: Row[] } | { kind: 'none'; reason: NoResults };
}

export type RunInfo = Omit<
  RunRecord,
  'v' | 'testTimeMs' | 'runProblems' | 'idRules' | 'fingerprintRules' | 'tests'
> & { repositoryRules: string };

/** A record and the sorted ids that its `testList` names. */
export interface NewRecord {
  record: RunRecord;
  list: string[];
  /** Entries that are not tests and have no failure. For this run's report; history drops it. */
  notTests?: number;
}

export const isFailure = ({ outcome }: { outcome: Outcome }): boolean =>
  outcome === 'failed' || outcome === 'error';

export const listName = (ids: readonly string[]): string =>
  createHash('sha256').update(ids.join('\n')).digest('hex').slice(0, 16);

const SHARD_KEYS = new Set([
  'shard',
  'shardIndex',
  'shardTotal',
  'split',
  'partition',
  'node_index',
]);

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sorted(value[key])]),
  );
};

const canonical = (entries: [string, unknown][]): string | null =>
  entries.length === 0 ? null : JSON.stringify(sorted(Object.fromEntries(entries)));

/** The environment and the shard of the `environment` input, which is `toJSON(matrix)`. */
export function environmentOf(
  input: string | undefined,
  platform: { os: string; arch: string },
  options: { environmentKey?: string; ignore?: readonly string[] } = {},
): { environment: string; shard: string | null } {
  const text = input?.trim() ?? '';
  let value: unknown = text;
  try {
    value = JSON.parse(text);
  } catch {
    // Not JSON: the text itself names the environment.
  }
  const entries = isObject(value) ? Object.entries(value) : [];
  const kept = entries.filter(([key]) => !SHARD_KEYS.has(key) && !options.ignore?.includes(key));
  const written = !isObject(value) && value !== null && text !== '' ? text : null;
  return {
    environment:
      options.environmentKey ??
      written ??
      canonical(kept) ??
      JSON.stringify({ arch: platform.arch, os: platform.os }),
    shard: canonical(entries.filter(([key]) => SHARD_KEYS.has(key))),
  };
}

const milliseconds = (value: number | null): number | null =>
  value === null ? null : Math.round(value);

function store(attempt: Attempt, testName: string, checkoutDir?: string): StoredAttempt {
  return {
    outcome: attempt.outcome,
    fingerprint:
      'failure' in attempt
        ? attempt.failure.fingerprint !== undefined
          ? attempt.failure.fingerprint
          : fingerprint(attempt.failure, { testName, ...(checkoutDir && { checkoutDir }) })
        : null,
    durationMs: attempt.outcome === 'skipped' ? null : milliseconds(attempt.durationMs),
  };
}

const attemptsOf = (test: TestResult): Attempt[] =>
  test.kind === 'single' ? test.attempts : test.results;

function rowOf(test: TestResult, position: number, checkoutDir?: string): Row | null {
  const attempts = attemptsOf(test).map((a) => store(a, test.id.name, checkoutDir));
  if (test.kind === 'ambiguous') return { test: position, kind: 'ambiguous', outcomes: attempts };
  if (attempts.some(isFailure)) {
    return { test: position, kind: 'attempts', attempts, reported: test.reported };
  }
  return attempts.every((a) => a.outcome === 'skipped')
    ? { test: position, kind: 'skipped' }
    : null;
}

function noResults(job: ParsedJob): NoResults | null {
  // A rejected report could hide anything, so nothing of the job is recorded (design 9.2).
  if (job.rejected.length > 0) return 'unreadable-report';
  if (job.reports.length === 0) return 'no-report';
  return job.tests.length === 0 ? 'empty-report' : null;
}

export function toRecord(job: ParsedJob, info: RunInfo, checkoutDir?: string): NewRecord {
  const reason = noResults(job);
  const tests = reason
    ? []
    : job.tests
        .map((test) => ({ key: keyOf(test.id), test }))
        .sort((a, b) => compare(a.key, b.key));
  const list = tests.map((t) => t.key);
  let testTime: number | null = null;
  const rows: Row[] = [];
  tests.forEach(({ test }, position) => {
    for (const attempt of attemptsOf(test)) {
      if (attempt.outcome === 'skipped' || attempt.durationMs === null) continue;
      testTime = (testTime ?? 0) + attempt.durationMs;
    }
    const row = rowOf(test, position, checkoutDir);
    if (row) rows.push(row);
  });
  // Field by field, so that the stored text has one order whatever the caller passed.
  const { key, commit, localChanges, platform, drift } = info;
  const record: RunRecord = {
    v: 1,
    recordId: info.recordId,
    key: {
      runId: key.runId,
      runAttempt: key.runAttempt,
      jobKey: {
        workflow: key.jobKey.workflow,
        job: key.jobKey.job,
        environment: key.jobKey.environment,
      },
      shard: key.shard,
    },
    source: info.source,
    commit: commit && { sha: commit.sha, from: commit.from },
    localChanges: localChanges && { diffHash: localChanges.diffHash },
    platform: { os: platform.os, arch: platform.arch },
    drift: { runnerImage: drift.runnerImage, fingerprint: drift.fingerprint },
    startedAt: info.startedAt,
    jobDurationMs: milliseconds(info.jobDurationMs),
    testTimeMs: milliseconds(testTime),
    runProblems: job.problems.length,
    idRules: { builtin: ID_RULES, repository: info.repositoryRules },
    fingerprintRules: FINGERPRINT_RULES,
    tests: reason ? { kind: 'none', reason } : { kind: 'reported', testList: listName(list), rows },
  };
  return { record, list, notTests: job.notTests };
}
