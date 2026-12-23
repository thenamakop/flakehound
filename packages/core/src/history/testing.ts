// Helpers shared by the history and analysis tests.
import type { RunInfo } from './record.js';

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
