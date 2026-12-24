// The names of artifacts and of the files in them (design 8.7).
import { createHash } from 'node:crypto';
import type { JobKey } from '@flakeverdict/core';

const hash = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 12);

/**
 * The job and its environment, so that the other environments of a job are found by name.
 * `history.generation` is part of the job: an artifact of an older one does not show the key, so a
 * raised generation is a new key.
 */
export const keyName = ({ workflow, job, environment }: JobKey, generation: number): string =>
  `${hash([workflow, job, generation])}.${hash(environment)}`;

export const fileName = (jobKey: JobKey, generation: number): string =>
  `${keyName(jobKey, generation)}.ndjson`;

export type Kind = 'history' | 'run';

/**
 * `key` is a key name, or `all` for the artifact of a report job. `passed` marks the records of a
 * job that had passed, which the report job can't see otherwise.
 */
export const artifactName = (
  kind: Kind,
  key: string,
  attempt: number,
  id: string,
  passed = false,
): string => `flakeverdict-${kind}-${key}-${attempt}-${id}${passed ? '-passed' : ''}`;

/** Of an HTML report. `parseName` knows no such name, so it is never read as history. */
export const reportName = (attempt: number, random: string): string =>
  `flakeverdict-report-${attempt}-${random.slice(0, 8)}.html`;

const NAME =
  /^flakeverdict-(history|run)-(all|[0-9a-f]{12}\.[0-9a-f]{12})-(\d+)-([0-9a-f-]+?)(-passed)?$/;

/** `id` is the record id, for the records of a test job. */
export function parseName(
  name: string,
): { kind: Kind; key: string; attempt: number; id: string; passed: boolean } | null {
  const [, kind, key, attempt, id, passed] = NAME.exec(name) ?? [];
  return kind && key && attempt && id
    ? { kind: kind as Kind, key, attempt: Number(attempt), id, passed: passed !== undefined }
    : null;
}
