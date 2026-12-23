// The reports of this job as one run record (design 2.3 to 2.6).
import { randomUUID } from 'node:crypto';
import {
  environmentOf,
  isFailure,
  type NewRecord,
  type RunInfo,
  toRecord,
} from '@flakeverdict/core';
import {
  type Config,
  commitOf,
  findReports,
  localChanges,
  missingFiles,
  type ReadReports,
  readReports,
} from '@flakeverdict/node';
import type { Api } from './api.js';
import type { Context } from './context.js';
import type { Inputs } from './inputs.js';

export interface Job {
  record: NewRecord;
  /** The record without the rejected files, so that the other files are still shown. */
  display: NewRecord;
  read: ReadReports;
  files: number;
  /** Named report files that are not there. */
  missing: string[];
}

/** When the job started, by GitHub's clock, and how long it has run. */
async function timesOf(api: Api | null, context: Context, id: number | null, now: () => number) {
  if (api && id !== null) {
    try {
      const job = await api.get<{ started_at?: string }>(
        `/repos/${context.repository}/actions/jobs/${id}`,
      );
      const started = Date.parse(job.started_at ?? '');
      if (!Number.isNaN(started)) {
        const duration = Math.max(0, api.githubNow() - started);
        return { startedAt: new Date(started).toISOString(), jobDurationMs: duration };
      }
    } catch {
      // Without `actions: read` there is no duration. The search says which permission to add.
    }
  }
  return { startedAt: new Date(api?.githubNow() ?? now()).toISOString(), jobDurationMs: null };
}

export async function readJob(
  inputs: Inputs,
  context: Context,
  { config, root, api, now }: { config: Config; root: string; api: Api | null; now: () => number },
): Promise<Job> {
  const files = findReports(inputs.reports);
  const read = await readReports(files, {
    dialect: inputs.dialect,
    maxTests: inputs.maxTests,
    checkoutDir: root,
    rules: config.rules,
  });
  const { environment, shard } = environmentOf(inputs.environment, context.platform);
  const times = await timesOf(api, context, inputs.job.checkRunId, now);
  const info: RunInfo = {
    recordId: randomUUID(),
    key: {
      runId: context.runId,
      runAttempt: context.runAttempt,
      jobKey: { workflow: context.workflow, job: context.job, environment },
      shard,
    },
    source: 'ci',
    commit: commitOf(undefined),
    localChanges: localChanges(),
    platform: context.platform,
    drift: {
      runnerImage: context.runnerImage,
      fingerprint: inputs.environmentFingerprint ?? null,
    },
    ...times,
    repositoryRules: config.rulesHash,
  };
  const record = toRecord(read.job, info, root);
  const display =
    read.job.rejected.length === 0 ? record : toRecord({ ...read.job, rejected: [] }, info, root);
  return { record, display, read, files: files.length, missing: missingFiles(inputs.reports) };
}

/** The counts of a report, from records: the report job has no report files. */
export function runStats(records: readonly NewRecord[]) {
  const run = { tests: 0, failed: 0, skipped: 0 };
  for (const { record, list } of records) {
    run.tests += list.length;
    for (const row of record.tests.kind === 'none' ? [] : record.tests.rows) {
      if (row.kind === 'skipped') run.skipped++;
      else if (row.kind === 'ambiguous') run.failed += row.outcomes.some(isFailure) ? 1 : 0;
      else if (isFailure({ outcome: row.reported })) run.failed++;
    }
  }
  return run;
}
