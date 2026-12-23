// The history of earlier runs, read from artifacts and saved as one (design 8.3, 8.7 and 8.8).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Alias,
  compactHistory,
  type History,
  type JobKey,
  mergeHistories,
  type NewRecord,
  readHistory,
  recordOnly,
  type Settings,
  writeHistory,
} from '@flakeverdict/core';
import { type Api, ApiError } from './api.js';
import { artifactName, fileName, type Kind, keyName, parseName } from './artifacts.js';
import type { Context } from './context.js';
import { defaultBranchCommits, type Run, TRUSTED_EVENTS, trustedRun } from './trust.js';
import { readZip } from './zip.js';

/** Runs with a usable full history that are enough (design 8.3, *tunable*). */
const FULL_RUNS = 5;
/** Runs that are looked at before the search gives up on finding more. */
const LOOKED = 20;
const MOST_RUNS = 100;
const OTHER_ENVIRONMENTS = 10;
/** Compare calls of one search: more while no full history was read, so that one is not lost. */
const COMPARES = 5;
const COMPARES_WITHOUT_HISTORY = 20;
/** Compare calls at the same time. */
const AT_ONCE = 5;
const MATRIX_DOCS =
  'https://github.com/thenamakop/flakeverdict/blob/master/docs/designs/detection-model.md#104-time-and-requests-in-the-action';

interface Artifact {
  id: number;
  name: string;
  expired: boolean;
  created_at: string;
}

/** What was found for one job key. */
export interface Found {
  jobKey: JobKey;
  histories: History[];
  /** The ids of the runs that gave a usable full history. */
  full: Set<string>;
  /** Full histories that were there and could not be read. */
  unreadable: number;
  /** Runs with a full history whose commit is no longer on the default branch. */
  removed: number;
  newer: boolean;
}

export interface Search {
  /** By key name. */
  found: Map<string, Found>;
  /** The newest history of each other environment of the same job. */
  others: History[];
  /** Why the search stopped before its end. */
  failed: { reason: string; kind: ApiError['kind']; need: string | null } | null;
  looked: number;
  expired: boolean;
  /** A history of another job or environment, for a job that has none. */
  elsewhere: JobKey | null;
  warnings: string[];
  /** The default branch. */
  branch: string | null;
  /** This run may write the history. */
  writes: boolean;
}

export interface SearchOptions {
  generation: number;
  /** `history-max-size`. */
  maxBytes: number;
  /** The files of artifacts that are read already, by artifact id and then job key. */
  read?: SentRecords['files'];
}

const listArtifacts = async (api: Api, context: Context, run: string | number) => {
  const all: Artifact[] = [];
  // A matrix can have more than one page of artifacts.
  for (let page = 1; page <= 5; page++) {
    const body = await api.get<{ total_count: number; artifacts: Artifact[] }>(
      `/repos/${context.repository}/actions/runs/${run}/artifacts?per_page=100&page=${page}`,
    );
    all.push(...body.artifacts);
    if (all.length >= body.total_count || body.artifacts.length === 0) break;
  }
  return all.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
};

/** The records that count (design 8.3), or null for a file that must not be used. */
function counted(history: History, artifact: Artifact, uploader: Run | null): History | null {
  const uploaded = Date.parse(artifact.created_at);
  // A cutoff in the future would win every merge.
  if (history.cutoff && Date.parse(history.cutoff.startedAt) > uploaded) return null;
  return {
    ...history,
    records: history.records.filter(
      (record) =>
        record.source === 'ci' &&
        Date.parse(record.startedAt) <= uploaded &&
        !(
          uploader &&
          record.key.runId === String(uploader.id) &&
          record.commit?.sha !== uploader.head_sha
        ),
    ),
  };
}

export async function searchHistories(
  api: Api,
  context: Context,
  jobKeys: readonly JobKey[],
  { generation, maxBytes, read }: SearchOptions,
): Promise<Search> {
  const search: Search = {
    found: new Map(
      jobKeys.map((jobKey) => [
        keyName(jobKey),
        { jobKey, histories: [], full: new Set(), unreadable: 0, removed: 0, newer: false },
      ]),
    ),
    others: [],
    failed: null,
    looked: 0,
    expired: false,
    elsewhere: null,
    warnings: [],
    branch: context.defaultBranch,
    writes: trustedWriter(context),
  };
  const jobs = new Set([...search.found.keys()].map((key) => key.split('.')[0]));
  const commits = defaultBranchCommits(api, context);
  let permission = 'actions: read';
  const recent = (sha: string) =>
    commits.recent(sha).catch((error: unknown) => {
      if (error instanceof ApiError && error.kind === 'permission') permission = 'contents: read';
      throw error;
    });
  const most = () =>
    [...search.found.values()].every((found) => found.full.size > 0)
      ? COMPARES
      : COMPARES_WITHOUT_HISTORY;
  /** For what is nice to have: any doubt is no. */
  const onBranch = async (sha: string) =>
    (await recent(sha)) || (await commits.compare(sha, most()))?.on === 'yes';
  /** By key name: the newest history of an environment that is not asked for. */
  const environments = new Map<string, { artifact: Artifact; run: Run }>();
  let stranger: { artifact: Artifact; run: Run; key: string } | null = null;
  const others = new Map<string, History>();
  let finished = 0;
  let seen = false;

  /** The wanted files of one artifact, by key name. */
  async function files(artifact: Artifact, wanted: (key: string) => boolean) {
    const known = read?.get(artifact.id);
    if (known) return new Map([...known].filter(([key]) => wanted(key)));
    const limit = 4 * maxBytes;
    const zip = await api.download(
      `/repos/${context.repository}/actions/artifacts/${artifact.id}/zip`,
      limit,
    );
    const names: string[] = [];
    readZip(zip, (name) => names.push(name) < 0, limit);
    const found = new Map<string, string>();
    for (const name of names) {
      const key = /^([0-9a-f]{12}\.[0-9a-f]{12})\.ndjson$/.exec(name)?.[1];
      if (!key || !wanted(key)) continue;
      // One at a time: the limit is for each history, and a report job puts several in one zip.
      for (const content of readZip(zip, (other) => other === name, limit).values()) {
        found.set(key, content);
      }
    }
    return found;
  }

  /** The job keys whose histories an artifact holds. */
  const holders = (artifact: Artifact): Found[] => {
    const key = parseName(artifact.name)?.key;
    if (key === 'all') return [...search.found.values()];
    const found = search.found.get(key ?? '');
    return found ? [found] : [];
  };
  const isHistory = (artifact: Artifact) => parseName(artifact.name)?.kind === 'history';

  function add(found: Found, content: string, artifact: Artifact, run: Run | null): void {
    const read = readHistory(content, { generation, jobKey: found.jobKey });
    const runId = run ? String(run.id) : context.runId;
    let problem: string | null = null;
    if ('history' in read) {
      const usable = counted(read.history, artifact, run);
      if (usable) {
        found.histories.push(usable);
        if (usable.kind === 'full') found.full.add(runId);
        return;
      }
      problem = 'its cutoff is later than the file';
    } else if (read.skipped.includes('newer flakeverdict')) {
      found.newer = true;
      return;
    } else {
      // A file of another generation is simply not asked for.
      const any = readHistory(content);
      if ('history' in any && any.history.generation !== generation) return;
      problem = read.skipped;
    }
    if (isHistory(artifact)) found.unreadable++;
    search.warnings.push(`a history of run ${runId} was skipped: ${problem}`);
  }

  /** Reads one artifact into what was found. Only a failure of the API stops the search. */
  async function take(artifact: Artifact, run: Run | null): Promise<void> {
    const unread = () => {
      if (isHistory(artifact)) for (const found of holders(artifact)) found.unreadable++;
    };
    try {
      const own = (key: string) => jobs.has(key.split('.')[0]);
      for (const [key, content] of await files(artifact, own)) {
        const found = search.found.get(key);
        if (found) add(found, content, artifact, run);
        else if (!others.has(key)) {
          const read = readHistory(content, { generation });
          if ('history' in read && run && read.history.kind === 'full') {
            const usable = counted(read.history, artifact, run);
            if (usable) others.set(key, usable);
          }
        }
      }
    } catch (error) {
      // A history that ran out of time was not read either.
      unread();
      if (error instanceof ApiError && error.kind !== 'other') throw error;
      search.warnings.push(
        `a history of run ${run?.id ?? context.runId} was skipped: ${(error as Error).message}`,
      );
    }
  }

  const enough = () => {
    const all = [...search.found.values()];
    if (all.every((found) => found.full.size >= FULL_RUNS)) return true;
    if (search.looked >= LOOKED && all.every((found) => found.full.size > 0)) return true;
    // A new project: nothing of flakeverdict in the newest finished runs.
    return finished >= LOOKED && !seen;
  };

  /** The artifacts of a run that are asked for. The others are noted for later. */
  function relevantOf(run: Run, artifacts: readonly Artifact[]): Artifact[] {
    const relevant: Artifact[] = [];
    for (const artifact of artifacts) {
      const name = parseName(artifact.name);
      if (!name) continue;
      seen = true;
      if (artifact.expired) search.expired = true;
      else if (name.key === 'all' || search.found.has(name.key)) relevant.push(artifact);
      else if (name.kind === 'history') {
        if (!jobs.has(name.key.split('.')[0])) stranger ??= { artifact, run, key: name.key };
        else if (!environments.has(name.key)) environments.set(name.key, { artifact, run });
      }
    }
    return relevant;
  }

  /** The records of runs on the branch, read once it is known which of them a history holds. */
  const later: { artifact: Artifact; run: Run }[] = [];
  async function readLater(): Promise<void> {
    const held = new Set(
      [...search.found.values()]
        .flatMap((found) => found.histories)
        .filter((history) => history.kind === 'full')
        .flatMap((history) => history.records.map((record) => record.recordId)),
    );
    for (const { artifact, run } of later.splice(0)) {
      if (!held.has(parseName(artifact.name)?.id ?? '')) await take(artifact, run);
    }
  }

  /** Starts the compare calls of the next runs that need one, so that several run at once. */
  async function askAhead(listed: readonly { run: Run; relevant: Artifact[] }[]) {
    let started = 0;
    for (const { run, relevant } of listed) {
      if (started === AT_ONCE) return;
      if (!relevant.some(isHistory) || (await recent(run.head_sha))) continue;
      if (!commits.compare(run.head_sha, most())) return;
      started++;
    }
  }

  try {
    // Earlier attempts of this run are read in every kind of run.
    if (context.runAttempt > 1) {
      for (const artifact of await listArtifacts(api, context, context.runId)) {
        const name = parseName(artifact.name);
        if (!name || artifact.expired || name.attempt >= context.runAttempt) continue;
        if (name.key === 'all' || search.found.has(name.key)) await take(artifact, null);
      }
    }
    const { repository, defaultBranch, workflow } = context;
    if (defaultBranch !== null && workflow !== null) {
      const file = encodeURIComponent(workflow.slice(workflow.lastIndexOf('/') + 1));
      const lists = await Promise.all(
        TRUSTED_EVENTS.map((event) =>
          api.get<{ workflow_runs: Run[] }>(
            `/repos/${repository}/actions/workflows/${file}/runs?branch=${encodeURIComponent(defaultBranch)}&event=${event}&per_page=${MOST_RUNS}`,
          ),
        ),
      );
      const runs = lists
        .flatMap((list) => list.workflow_runs)
        .filter((run) => trustedRun(run, context) && String(run.id) !== context.runId)
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .slice(0, MOST_RUNS);
      for (let next = 0; next < runs.length && !enough(); ) {
        // 5 is the usual case. A longer search asks about 10 at a time.
        const batch = runs.slice(next, next + (next < 10 ? 5 : 10));
        next += batch.length;
        const artifacts = await Promise.all(
          batch.map((run) => listArtifacts(api, context, run.id)),
        );
        const listed = batch.map((run, i) => ({
          run,
          relevant: relevantOf(run, artifacts[i] ?? []),
        }));
        for (const [i, { run, relevant }] of listed.entries()) {
          if (enough()) break;
          const full = relevant.filter(isHistory);
          let trusted = relevant.length > 0 && (await recent(run.head_sha));
          // Only a run with a full history is worth a compare call.
          if (!trusted && full.length > 0) {
            await askAhead(listed.slice(i));
            const answer = await commits.compare(run.head_sha, most());
            trusted = answer?.on === 'yes';
            const concerned = new Set(full.flatMap(holders));
            if (answer?.on === 'no') for (const found of concerned) found.removed++;
            if (answer?.on === 'unknown') {
              for (const found of concerned) found.unreadable++;
              search.warnings.push(
                `a history of run ${run.id} was skipped: its commit could not be checked: ${answer.why}`,
              );
            }
          }
          for (const artifact of trusted ? relevant : []) {
            if (isHistory(artifact)) await take(artifact, run);
            else later.push({ artifact, run });
          }
          search.looked++;
          if (run.status === 'completed' && run.conclusion !== 'cancelled') finished++;
        }
        // Without a full history there is nothing to leave out, and the time could run out.
        if (most() === COMPARES_WITHOUT_HISTORY) await readLater();
      }
      await readLater();
    }
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    search.failed = {
      reason: error.message,
      kind: error.kind,
      need: error.kind === 'permission' ? permission : null,
    };
  }

  // What is nice to have: a failure here changes nothing but a comparison or a message.
  try {
    for (const { artifact, run } of [...environments.values()].slice(0, OTHER_ENVIRONMENTS)) {
      if (!search.failed && (await onBranch(run.head_sha))) await take(artifact, run);
    }
    const none = [...search.found.values()].some((found) => found.histories.length === 0);
    if (none && stranger && !search.failed && (await onBranch(stranger.run.head_sha))) {
      const { artifact, key } = stranger;
      for (const content of (await files(artifact, (name) => name === key)).values()) {
        const read = readHistory(content, { generation });
        if ('history' in read) search.elsewhere = read.history.jobKey;
      }
    }
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
  search.others = [...others.values()];
  return search;
}

const named = ({ job, environment }: JobKey) => `'${job ?? 'unknown'}' (${environment})`;

/** What is said about the history of one job key, in the words of design 8.8 and 11.5. */
export function historyMessages(search: Search, found: Found, retentionDays: number): string[] {
  const messages: string[] = [];
  const { failed, writes } = search;
  const later = writes
    ? 'This run was saved and will be added later'
    : 'The results of this run count for re-runs of this run only';
  const anew = writes ? ', starting a new one' : '';
  if (startsAnew(search, found)) {
    return [`no full history found in the ${search.looked} runs that could be read in time${anew}`];
  }
  if (failed?.need) messages.push(`add ${failed.need} to use history`);
  else if (failed) {
    const limit =
      failed.kind === 'rate-limit'
        ? `. A matrix needs fewer requests with one report job: ${MATRIX_DOCS}`
        : '';
    messages.push(
      found.full.size > 0
        ? `history was read only in part: ${failed.reason}${limit}`
        : `history unavailable: ${failed.reason}. ${later}${limit}`,
    );
  }
  if (found.newer) {
    messages.push('history was written by a newer flakeverdict; update this one');
  }
  if (failed || found.newer || found.full.size > 0) return messages;
  if (found.unreadable > 0) {
    messages.push(`history unavailable: none of the histories found could be read. ${later}`);
  } else if (found.removed > 0) {
    const which =
      found.removed === 1
        ? 'the commit of 1 run with a history is'
        : `the commits of ${found.removed} runs with a history are`;
    messages.push(`${which} no longer on ${search.branch}${anew}`);
  } else if (search.elsewhere || search.others[0]) {
    const other = search.elsewhere ?? (search.others[0] as History).jobKey;
    messages.push(
      `no history for job ${named(found.jobKey)}; the workflow has history for ${named(other)}. Was the job renamed, or a matrix value changed?`,
    );
  } else if (search.expired) {
    messages.push(
      `no trusted run in the last ${retentionDays} days, starting fresh. A nightly run of this workflow keeps the history`,
    );
  } else messages.push('no history yet');
  return messages;
}

/** May this run write a history over the ones that were found (design 8.7 and 8.8)? */
export function mayReplace(search: Search, found: Found): boolean {
  if (found.newer) return false;
  if (found.full.size > 0) return true;
  if (search.failed) return startsAnew(search, found);
  return found.unreadable === 0;
}

/** A search that ran out of time after 20 runs found none to lose (design 8.3). */
const startsAnew = (search: Search, found: Found): boolean =>
  search.failed?.kind === 'timeout' &&
  search.looked >= LOOKED &&
  found.full.size === 0 &&
  found.unreadable === 0;

export const trustedWriter = (context: Context): boolean =>
  (TRUSTED_EVENTS as readonly string[]).includes(context.event) &&
  context.defaultBranch !== null &&
  context.ref === `refs/heads/${context.defaultBranch}`;

export type Upload = (
  name: string,
  files: string[],
  folder: string,
  retentionDays: number,
) => Promise<void>;

export interface Saved {
  state: 'saved' | 'record-only' | 'not-saved';
  messages: string[];
}

/** Uploads files that are made here, so that none has a name from outside. */
export async function uploadFiles(
  upload: Upload,
  temp: string,
  name: string,
  files: ReadonlyMap<string, string>,
  retentionDays: number,
): Promise<void> {
  const folder = mkdtempSync(join(temp, 'flakeverdict-'));
  try {
    const paths = [...files].map(([file, content]) => {
      writeFileSync(join(folder, file), content);
      return join(folder, file);
    });
    await upload(name, paths, folder, retentionDays);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export interface Saving {
  upload: Upload;
  context: Context;
  generation: number;
  settings: Settings;
  aliases: readonly Alias[];
  retentionDays: number;
  recordId: string;
  /** The artifact is for one job key, or for `all` of them. */
  name: string;
  /** The job had passed when this was uploaded. */
  passed?: boolean;
}

export interface Merged extends Saved {
  /** The sizes of the histories that were saved, or that were too large. */
  sizes: { bytes: number; runs: number }[];
}

/** The records of this run for one job key, and what was found for it. */
export interface Item {
  found: Found;
  records: NewRecord[];
}

/** A full history from a trusted run that could read it; else only the records of this run. */
export async function saveRuns(
  items: readonly Item[],
  search: Search | null,
  options: Saving,
): Promise<Merged> {
  const { upload, context, generation, settings, aliases, retentionDays, recordId } = options;
  const messages: string[] = [];
  const sizes: Merged['sizes'] = [];
  const trusted = trustedWriter(context);
  const files = new Map<string, string>();
  let kind: Kind = 'run';
  let leftOut = false;
  for (const { found, records } of items) {
    const tested = records.filter((r) => !trusted || r.record.commit?.sha === context.sha);
    leftOut ||= tested.length < records.length;
    const [first, ...rest] = tested.map((record) => recordOnly(record, generation));
    if (!first) continue;
    const own = mergeHistories([first, ...rest]);
    let content = writeHistory(own);
    if (trusted && search && mayReplace(search, found)) {
      const compacted = compactHistory(mergeHistories([own, ...found.histories]), {
        settings,
        aliases,
      });
      messages.push(...compacted.messages);
      sizes.push({ bytes: compacted.bytes, runs: compacted.runs });
      if (compacted.content !== null) {
        kind = 'history';
        content = compacted.content;
      }
    }
    files.set(fileName(found.jobKey), content);
  }
  if (leftOut) {
    messages.push('this run was not added to history, because it tested another commit');
  }
  if (files.size === 0) return { state: 'not-saved', messages, sizes };
  const name = artifactName(
    kind,
    options.name,
    context.runAttempt,
    recordId,
    kind === 'run' && options.passed,
  );
  try {
    await uploadFiles(upload, context.temp, name, files, retentionDays);
  } catch (error) {
    messages.push(`history was not saved: ${(error as Error).message}`);
    return { state: 'not-saved', messages, sizes };
  }
  return { state: kind === 'history' ? 'saved' : 'record-only', messages, sizes };
}

/** What a test job of this run sent to the report job. */
export interface Sent {
  record: NewRecord;
  jobKey: JobKey;
  passed: boolean;
}

/** Results of this run's test jobs that are downloaded at the same time. */
const DOWNLOADS = 10;

export interface SentRecords {
  sent: Sent[];
  warnings: string[];
  /** Artifacts of test jobs that could not be read. */
  unread: number;
  /** One of them was refused for a missing permission. */
  denied: boolean;
  /**
   * What was read, by artifact id and then job key, so that the history search asks for none of it
   * again. An artifact that could not be read has no files: it is counted already.
   */
  files: Map<number, Map<string, string>>;
}

/**
 * The records that the test jobs of this run uploaded: of each job key and shard, those of the
 * latest attempt. Earlier attempts are read with the history.
 */
export async function sentRecords(
  api: Api,
  context: Context,
  { generation, maxBytes }: SearchOptions,
): Promise<SentRecords> {
  const artifacts = (await listArtifacts(api, context, context.runId)).filter((artifact) => {
    const name = parseName(artifact.name);
    if (artifact.expired || name?.kind !== 'run' || name.key === 'all') return false;
    return name.attempt <= context.runAttempt;
  });

  const files: SentRecords['files'] = new Map();
  async function read(artifact: Artifact) {
    const name = parseName(artifact.name);
    files.set(artifact.id, new Map());
    const zip = await api.download(
      `/repos/${context.repository}/actions/artifacts/${artifact.id}/zip`,
      4 * maxBytes,
    );
    const content = readZip(zip, (file) => file === `${name?.key}.ndjson`, 4 * maxBytes);
    const text = content.get(`${name?.key}.ndjson`) ?? '';
    files.set(artifact.id, new Map([[name?.key ?? '', text]]));
    const read = readHistory(text, { generation });
    if (!('history' in read) || keyName(read.history.jobKey) !== name?.key) {
      throw new Error('skipped' in read ? read.skipped : 'it is of another job');
    }
    const found: (Sent & { attempt: number })[] = [];
    const { jobKey, records, lists } = read.history;
    for (const record of records) {
      if (record.key.runId !== context.runId || record.source !== 'ci') continue;
      const list = record.tests.kind === 'none' ? [] : lists.get(record.tests.testList);
      found.push({
        record: { record, list: list as string[] },
        jobKey,
        passed: name.passed,
        attempt: record.key.runAttempt,
      });
    }
    return found;
  }

  const sent: (Sent & { attempt: number })[] = [];
  const warnings = new Set<string>();
  let unread = 0;
  let denied = false;
  for (let next = 0; next < artifacts.length; next += DOWNLOADS) {
    const batch = await Promise.allSettled(artifacts.slice(next, next + DOWNLOADS).map(read));
    for (const result of batch) {
      if (result.status === 'fulfilled') {
        sent.push(...result.value);
        continue;
      }
      unread++;
      denied ||= result.reason instanceof ApiError && result.reason.kind === 'permission';
      warnings.add(`the results of a test job were skipped: ${(result.reason as Error).message}`);
    }
  }
  const place = ({ jobKey, record }: Sent) => `${keyName(jobKey)} ${record.record.key.shard}`;
  const latest = new Map<string, number>();
  for (const one of sent) {
    latest.set(place(one), Math.max(one.attempt, latest.get(place(one)) ?? 0));
  }
  return {
    sent: sent.filter((one) => one.attempt === latest.get(place(one))),
    warnings: [...warnings],
    unread,
    denied,
    files,
  };
}
