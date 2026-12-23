// One run record of reports that are on disk.
import { type History, type NewRecord, type ParsedJob, toRecord } from '@flakeverdict/core';
import { commitOf, localChanges, platform, sha256 } from './project.js';
import type { ReadReports } from './reports.js';

/** The record of these reports, made only from what is in them and the commit: no clock. */
export function localRecord(
  read: ReadReports,
  history: History,
  about: { sha?: string | undefined; rulesHash: string; checkoutDir: string; job?: ParsedJob },
): NewRecord {
  const commit = commitOf(about.sha);
  const startedAt = read.writtenAt.toISOString();
  const id = sha256([read.hash, startedAt, commit?.sha, about.rulesHash].join('\n')).slice(0, 32);
  return toRecord(
    about.job ?? read.job,
    {
      recordId: id,
      key: { runId: id, runAttempt: 1, jobKey: history.jobKey, shard: null },
      source: 'local',
      commit,
      localChanges: localChanges(),
      platform,
      drift: { runnerImage: process.env.ImageVersion ?? null, fingerprint: null },
      startedAt,
      jobDurationMs: null,
      repositoryRules: about.rulesHash,
    },
    about.checkoutDir,
  );
}
