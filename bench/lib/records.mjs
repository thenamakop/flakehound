// Executions as CI writes them (design 2.4), made with the project's own reader and record code.
// A local record would never be compared across calls (design 2.5).
import { join } from 'node:path';
import { mergeHistories, recordOnly, toRecord } from '../../packages/core/dist/index.js';
import { readReports } from '../../packages/node/dist/index.js';
import { RUNNERS } from './store.mjs';

const START = Date.UTC(2026, 0, 1);
const HOUR = 3_600_000;
// The same on every machine, so that one seed gives the same records.
const PLATFORM = { os: 'Linux', arch: 'X64' };
const JOB = {
  workflow: '.github/workflows/ci.yml',
  job: 'test',
  environment: JSON.stringify({ arch: PLATFORM.arch, os: PLATFORM.os }),
};

export async function readExecution(folder, checkoutDir) {
  const files = RUNNERS.map((runner) => join(folder, `${runner}.xml`));
  const { job } = await readReports(files, { checkoutDir, rules: [] });
  if (job.rejected.length > 0) throw new Error(job.rejected[0].message);
  return job;
}

export function recordOf(job, { seed, commit, runId, attempt, index }, checkoutDir) {
  const made = toRecord(
    job,
    {
      recordId: `s${seed}-${runId}-${attempt}`,
      key: { runId, runAttempt: attempt, jobKey: JOB, shard: null },
      source: 'ci',
      commit: { sha: commit.toString(16).padStart(40, '0'), from: 'checkout' },
      localChanges: null,
      platform: PLATFORM,
      drift: { runnerImage: null, fingerprint: null },
      startedAt: new Date(START + index * HOUR).toISOString(),
      jobDurationMs: null,
      repositoryRules: 'none',
    },
    checkoutDir,
  );
  // Times are the one thing that differs between two runs of the same seed.
  made.record.testTimeMs = null;
  for (const row of made.record.tests.rows) {
    for (const attempted of row.attempts ?? row.outcomes ?? []) attempted.durationMs = null;
  }
  return made;
}

export const historyOf = (records) => mergeHistories(records.map((made) => recordOnly(made, 1)));
