// Design 8.3, 8.7, 8.8 and 11.5, against a fake GitHub and a fake upload.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import {
  type History,
  type JobKey,
  type NewRecord,
  parseJUnit,
  readHistory,
  readSettings,
  recordOnly,
  toRecord,
  writeHistory,
} from '@flakeverdict/core';
import { afterAll, describe, expect, test } from 'vitest';
import { githubApi } from './api.js';
import { artifactName, fileName, keyName } from './artifacts.js';
import type { Context } from './context.js';
import { type Found, historyMessages, type Saving, saveRuns, searchHistories } from './history.js';
import { type FakeArtifact, type FakeRun, fakeGitHub, HEAD, type Repo } from './testing.js';

const temp = mkdtempSync(join(tmpdir(), 'flakeverdict-'));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const jobKey: JobKey = {
  workflow: '.github/workflows/ci.yml',
  job: 'test',
  environment: '{"node":"24"}',
};
const key = keyName(jobKey);

const context: Context = {
  repository: 'o/r',
  defaultBranch: 'master',
  workflow: jobKey.workflow,
  apiUrl: 'https://api.test',
  graphqlUrl: 'https://api.test/graphql',
  serverUrl: 'https://github.test',
  runId: '9000',
  runAttempt: 1,
  job: 'test',
  ref: 'refs/heads/master',
  sha: HEAD,
  event: 'push',
  platform: { os: 'Linux', arch: 'X64' },
  runnerImage: null,
  temp,
  pull: null,
};

/** A record of one passing test, from run `n`. */
async function record(
  n: number,
  { sha = HEAD, startedAt = '2026-12-01T00:00:00Z', source = 'ci', of = jobKey } = {},
): Promise<NewRecord> {
  const xml = '<testsuite name="s"><testcase classname="c" name="adds"/></testsuite>';
  const job = await parseJUnit([{ name: 'r.xml', data: [Buffer.from(xml)] }], {});
  return toRecord(job, {
    recordId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    key: { runId: String(n), runAttempt: 1, jobKey: of, shard: null },
    source: source as 'ci',
    commit: { sha, from: 'checkout' },
    localChanges: null,
    platform: context.platform,
    drift: { runnerImage: null, fingerprint: null },
    startedAt,
    jobDurationMs: null,
    repositoryRules: 'none',
  });
}

function full(...records: NewRecord[]): History {
  const each = records.map((r) => recordOnly(r, 1));
  return {
    ...(each[0] as History),
    kind: 'full',
    lists: new Map(each.flatMap((history) => [...history.lists])),
    records: records.map((r) => r.record),
  };
}

const artifact = (history: History, attempt = 1): FakeArtifact => ({
  name: artifactName(
    history.kind === 'full' ? 'history' : 'run',
    keyName(history.jobKey),
    attempt,
    history.records[0]?.recordId ?? 'ab',
  ),
  files: { [fileName(history.jobKey)]: writeHistory(history) },
});

/** A trusted run that saved a full history with its own record. */
const saved = async (n: number, change: Partial<FakeRun> = {}): Promise<FakeRun> => ({
  id: n,
  artifacts: [artifact(full(await record(n, { sha: change.head_sha ?? HEAD })))],
  ...change,
});

async function search(repo: Repo, change: Partial<Context> = {}, keys = [jobKey], budgetMs = 5000) {
  const github = fakeGitHub(repo);
  const api = githubApi({
    url: 'https://api.test',
    token: 't',
    budgetMs,
    fetch: github.fetch,
    now: Date.now,
  });
  const result = await searchHistories(api, { ...context, ...change }, keys, {
    generation: 1,
    maxBytes: 100_000,
  });
  const found = result.found.get(key) as Found;
  return {
    result,
    found,
    requests: github.requests,
    runs: found.histories.flatMap((h) => h.records.map((r) => Number(r.key.runId))),
    messages: historyMessages(result, found, 14),
  };
}

describe('which histories are read', () => {
  test('stops after 5 runs with a full history, newest first', async () => {
    const runs = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => saved(n)));
    const { runs: read, messages } = await search({ runs });
    expect(read).toEqual([8, 7, 6, 5, 4]);
    expect(messages).toEqual([]);
  });

  test('asks once for each of the three trusted events, on the default branch', async () => {
    const { requests } = await search({});
    expect(requests.filter((r) => r.startsWith('actions/workflows/'))).toEqual(
      ['push', 'schedule', 'workflow_dispatch'].map(
        (e) => `actions/workflows/ci.yml/runs?branch=master&event=${e}&per_page=100`,
      ),
    );
  });

  test.each([
    ['a pull request', { event: 'pull_request' }],
    ['another branch', { head_branch: 'feature' }],
    ['a fork', { head_repository: { full_name: 'fork/r' } }],
    ['another workflow', { path: '.github/workflows/other.yml' }],
    ['a commit that was removed', { head_sha: 'removed' }],
  ])('a history of %s is not read', async (_name, change) => {
    const { runs, requests } = await search({ runs: [await saved(1, change)] });
    expect(runs).toEqual([]);
    expect(requests.filter((r) => r.includes('/zip'))).toEqual([]);
  });

  test('a trusted run 150 commits back is found through the compare call', async () => {
    const commits = Array.from({ length: 200 }, (_, i) => `c${i}`);
    const { runs, requests } = await search({
      commits,
      runs: [await saved(1, { head_sha: 'c150' })],
    });
    expect(runs).toEqual([1]);
    expect(requests.filter((r) => r.startsWith('compare/'))).toHaveLength(1);
  });

  test('a record of another commit than its run is dropped', async () => {
    const other = full(await record(1, { sha: 'b'.repeat(40) }), await record(2));
    const { runs } = await search({ runs: [{ id: 1, artifacts: [artifact(other)] }] });
    expect(runs).toEqual([2]);
  });

  test('a record from the future, or of a local run, is dropped', async () => {
    const history = full(
      await record(1, { startedAt: '9999-01-01T00:00:00Z' }),
      await record(2, { source: 'local' }),
      await record(3),
    );
    const { runs } = await search({ runs: [{ id: 3, artifacts: [artifact(history)] }] });
    expect(runs).toEqual([3]);
  });

  test('a file whose cutoff is in the future is skipped', async () => {
    const cutoff = {
      startedAt: '9999-01-01T00:00:00Z',
      runId: '1',
      runAttempt: 1,
      shard: null,
      recordId: 'x',
    };
    const bad = { ...full(await record(2)), cutoff };
    const { result, runs } = await search({
      runs: [await saved(1), { id: 2, artifacts: [artifact(bad)] }],
    });
    expect(runs).toEqual([1]);
    expect(result.warnings).toEqual([
      'a history of run 2 was skipped: its cutoff is later than the file',
    ]);
  });

  test('earlier attempts of this run are read, whatever the event', async () => {
    const earlier = artifact(recordOnly(await record(9000), 1));
    const later = artifact(recordOnly(await record(9001), 1), 2);
    const { runs, messages } = await search(
      { runs: [{ id: 9000, event: 'pull_request', artifacts: [earlier, later] }] },
      { runAttempt: 2, event: 'pull_request', ref: 'refs/pull/1/merge' },
    );
    expect(runs).toEqual([9000]);
    expect(messages).toEqual(['no history yet']);
  });

  test('a new project stops after 20 finished runs', async () => {
    const runs = Array.from({ length: 60 }, (_, i) => ({ id: i + 1 }));
    const { result, messages } = await search({ runs });
    expect(result.looked).toBe(20);
    expect(messages).toEqual(['no history yet']);
  });

  test('keeps looking past 20 runs while there is no full history', async () => {
    const records = await Promise.all(
      Array.from({ length: 30 }, async (_, i) => ({
        id: i + 2,
        artifacts: [artifact(recordOnly(await record(i + 2), 1))],
      })),
    );
    const { runs } = await search({ runs: [await saved(1), ...records] });
    expect(runs).toContain(1);
    expect(runs).toHaveLength(31);
  });
});

describe('what is said when something is wrong', () => {
  test('a job that was renamed', async () => {
    const other = { ...jobKey, job: 'unit-tests' };
    const history = full(await record(1, { of: other }));
    const { messages } = await search({ runs: [{ id: 1, artifacts: [artifact(history)] }] });
    expect(messages).toEqual([
      `no history for job 'test' ({"node":"24"}); the workflow has history for 'unit-tests' ({"node":"24"}). Was the job renamed, or a matrix value changed?`,
    ]);
  });

  test('another environment of the job is read for the comparison', async () => {
    const other = { ...jobKey, environment: '{"node":"22"}' };
    const runs = await Promise.all(
      [1, 2].map(async (n) => ({
        id: n,
        artifacts: [artifact(full(await record(n, { of: other })))],
      })),
    );
    const { result, messages } = await search({ runs });
    expect(result.others.map((h) => h.records.map((r) => r.key.runId))).toEqual([['2']]);
    expect(messages[0]).toContain('the workflow has history for');
  });

  test('a history that expired', async () => {
    const gone = { ...artifact(full(await record(1))), expired: true };
    const { messages } = await search({ runs: [{ id: 1, artifacts: [gone] }] });
    expect(messages).toEqual([
      'no trusted run in the last 14 days, starting fresh. A nightly run of this workflow keeps the history',
    ]);
  });

  test('one damaged file is skipped and the others are used', async () => {
    const damaged = {
      name: artifactName('history', key, 1, 'ab'),
      files: { [fileName(jobKey)]: '{' },
    };
    const { result, runs, messages } = await search({
      runs: [await saved(1), { id: 2, artifacts: [damaged] }],
    });
    expect(runs).toEqual([1]);
    expect(result.warnings[0]).toMatch(/^a history of run 2 was skipped: /);
    expect(messages).toEqual([]);
  });

  test('a file that is too large is skipped', async () => {
    const big = {
      name: artifactName('history', key, 1, 'ab'),
      files: { [fileName(jobKey)]: 'x'.repeat(500_000) },
    };
    const { result, messages } = await search({ runs: [{ id: 1, artifacts: [big] }] });
    expect(result.warnings).toEqual([
      'a history of run 1 was skipped: the files are over 400000 bytes',
    ]);
    expect(messages).toEqual([
      'history unavailable: none of the histories found could be read. This run was saved and will be added later',
    ]);
  });

  test('a newer format', async () => {
    const newer = {
      name: artifactName('history', key, 1, 'ab'),
      files: { [fileName(jobKey)]: '{"v":2}\n' },
    };
    const { messages } = await search({ runs: [await saved(1), { id: 2, artifacts: [newer] }] });
    expect(messages).toEqual(['history was written by a newer flakeverdict; update this one']);
  });

  const forbidden = () =>
    new Response('{"message":"Resource not accessible by integration"}', { status: 403 });

  test('no actions: read', async () => {
    const { messages } = await search({
      fail: (p) => (p.includes('/actions/') ? forbidden() : null),
    });
    expect(messages).toEqual(['add actions: read to use history']);
  });

  test('no contents: read on a private repository', async () => {
    const { messages } = await search({
      runs: [await saved(1)],
      fail: (p) => (p.endsWith('/commits') ? forbidden() : null),
    });
    expect(messages).toEqual(['add contents: read to use history']);
  });

  test('the request limit, with where to read about a matrix', async () => {
    const limited = () => new Response('{"message":"API rate limit exceeded"}', { status: 403 });
    const { messages } = await search({ fail: limited });
    expect(messages[0]).toMatch(
      /^history unavailable: GitHub answered 403 .*will be added later.*104-time-and-requests/,
    );
  });

  test('the time limit before 20 runs', async () => {
    const { messages } = await search(
      { runs: [await saved(1)], fail: (p) => (p.endsWith('/zip') ? 'hang' : null) },
      {},
      [jobKey],
      200,
    );
    expect(messages).toEqual([
      'history unavailable: GitHub took more than 0.2 s. This run was saved and will be added later',
    ]);
  });
});

/** Writes this run over what a search found, and gives back what was uploaded. */
async function write(repo: Repo, change: Partial<Context> = {}, settings = readSettings()) {
  const at = { ...context, ...change };
  const found = await search(repo, change);
  const uploads: { name: string; history: History }[] = [];
  const options: Saving = {
    context: at,
    generation: 1,
    settings,
    aliases: [],
    retentionDays: 14,
    recordId: '11111111-1111-4111-8111-111111111111',
    name: key,
    async upload(name, [file = ''], folder) {
      expect(basename(file)).toBe(fileName(jobKey));
      expect(file.startsWith(folder)).toBe(true);
      const read = readHistory(readFileSync(file, 'utf8'));
      if (!('history' in read)) throw new Error(read.skipped);
      uploads.push({ name, history: read.history });
    },
  };
  const item = { found: found.found, records: [await record(9000)] };
  const result = await saveRuns([item], found.result, options);
  const runs = uploads[0]?.history.records.map((r) => Number(r.key.runId));
  return { ...result, uploads, runs, options, found };
}

describe('writing', () => {
  test('a trusted run merges, adds itself and uploads a full history', async () => {
    const { state, uploads, runs, sizes } = await write({ runs: [await saved(1), await saved(2)] });
    expect(state).toBe('saved');
    expect(uploads[0]?.name).toBe(
      `flakeverdict-history-${key}-1-11111111-1111-4111-8111-111111111111`,
    );
    expect(uploads[0]?.history.kind).toBe('full');
    expect(runs?.sort()).toEqual([1, 2, 9000]);
    expect(sizes.map((s) => s.runs)).toEqual([3]);
  });

  test('the first run starts a history', async () => {
    const { state, runs } = await write({});
    expect([state, runs]).toEqual(['saved', [9000]]);
  });

  test.each([
    ['a pull request', { event: 'pull_request', ref: 'refs/pull/1/merge' }],
    ['another branch', { ref: 'refs/heads/feature' }],
  ])('%s uploads only its own record', async (_name, change) => {
    const { state, uploads, runs } = await write({ runs: [await saved(1)] }, change);
    expect(state).toBe('record-only');
    expect(uploads[0]?.name).toMatch(/^flakeverdict-run-/);
    expect(runs).toEqual([9000]);
  });

  test('a run that could not read the history does not replace it', async () => {
    const { state, uploads } = await write({
      fail: (p) => (p.includes('/workflows/') ? new Response('', { status: 500 }) : null),
    });
    expect(state).toBe('record-only');
    expect(uploads[0]?.history.kind).toBe('record');
  });

  test('a run of another commit is not added', async () => {
    const { state, uploads, messages } = await write({}, { sha: 'c'.repeat(40) });
    expect([state, uploads]).toEqual(['not-saved', []]);
    expect(messages).toEqual([
      'this run was not added to history, because it tested another commit',
    ]);
  });

  test('a history that does not fit is not saved over', async () => {
    const settings = readSettings({ historyMaxBytes: 10 });
    const { state, messages } = await write({}, {}, settings);
    expect(state).toBe('record-only');
    expect(messages[0]).toMatch(/^history is off: /);
  });

  test('a failed upload is a message', async () => {
    const { options, found } = await write({});
    const failing = {
      ...options,
      upload: async () => {
        throw new Error('storage is full');
      },
    };
    const item = { found: found.found, records: [await record(9000)] };
    const result = await saveRuns([item], found.result, failing);
    expect(result.state).toBe('not-saved');
    expect(result.messages).toEqual(['history was not saved: storage is full']);
  });
});
