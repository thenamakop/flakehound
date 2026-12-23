// Helpers shared by the history and analysis tests.
import { keyOf } from '../ingest/normalize.js';
import { listName, type NewRecord, type Row, type RunInfo, type RunRecord } from './record.js';

/** The run of the example in design 2.7. */
export const runInfo = (changes: Partial<RunInfo> = {}): RunInfo => ({
  recordId: '6f0c1b1e-6a55-4f0e-9a0e-0d8a5b8f2c11',
  key: {
    runId: '1658821493',
    runAttempt: 1,
    jobKey: { workflow: '.github/workflows/ci.yml', job: 'test', environment: '{"node":"24"}' },
    shard: null,
  },
  source: 'ci',
  commit: { sha: 'ffac537e6cbbf934b08745a378932722df287a53', from: 'checkout' },
  localChanges: null,
  platform: { os: 'Linux', arch: 'X64' },
  drift: { runnerImage: null, fingerprint: null },
  startedAt: '2026-12-22T14:03:11Z',
  jobDurationMs: null,
  repositoryRules: 'none',
  ...changes,
});

export const IDS = ['adds', 'checkout', 'empties', 'gifts'].map((name) =>
  keyOf({ suite: 'cart', classname: 'cart.test.ts', name }),
);

/** Run number `n`, started `n` minutes after the first one. */
export function madeRecord(
  n: number,
  changes: Partial<RunRecord> = {},
  rows: Row[] = [],
  list: readonly string[] = IDS,
): NewRecord {
  const { repositoryRules: _, ...info } = runInfo();
  const record: RunRecord = {
    v: 1,
    ...info,
    recordId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    key: { ...info.key, runId: String(1000 + n) },
    startedAt: new Date(Date.UTC(2026, 11, 1, 0, n)).toISOString(),
    testTimeMs: null,
    runProblems: 0,
    idRules: { builtin: 1, repository: 'none' },
    fingerprintRules: 1,
    tests: { kind: 'reported', testList: listName(list), rows },
    ...changes,
  };
  return { record, list: [...list] };
}
