// Design 8.3, 8.7, 8.8 and 11.5, against a fake GitHub and a fake upload.
import { randomBytes } from 'node:crypto';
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
import {
  type Found,
  historyMessages,
  mayReplace,
  type Saving,
  saveRuns,
  searchHistories,
  sentRecords,
  zipLimit,
} from './history.js';
import { type FakeArtifact, type FakeRun, fakeGitHub, HEAD, type Repo } from './testing.js';

const temp = mkdtempSync(join(tmpdir(), 'flakeverdict-'));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const jobKey: JobKey = {
  workflow: '.github/workflows/ci.yml',
  job: 'test',
  environment: '{"node":"24"}',
};
const key = keyName(jobKey, 1);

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
  { sha = HEAD, startedAt = '2026-12-01T00:00:00Z', source = 'ci', of = jobKey, id = n } = {},
): Promise<NewRecord> {
  const xml = '<testsuite name="s"><testcase classname="c" name="adds"/></testsuite>';
  const job = await parseJUnit([{ name: 'r.xml', data: [Buffer.from(xml)] }], {});
  return toRecord(job, {
    recordId: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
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
    keyName(history.jobKey, 1),
    attempt,
    history.records[0]?.recordId ?? 'ab',
  ),
  files: { [fileName(history.jobKey, 1)]: writeHistory(history) },
});

/** A trusted run that saved a full history with its own record. */
const saved = async (n: number, change: Partial<FakeRun> = {}): Promise<FakeRun> => ({
  id: n,
  artifacts: [artifact(full(await record(n, { sha: change.head_sha ?? HEAD })))],
  ...change,
});

async function search(
  repo: Repo,
  change: Partial<Context> = {},
  keys = [jobKey],
  budgetMs = 5000,
  delayMs = 0,
  generation = 1,
) {
  const github = fakeGitHub(repo);
  let open = 0;
  let mostZips = 0;
  const slow = (async (input: string, init?: RequestInit) => {
    const zipped = input.endsWith('/zip');
    if (zipped) mostZips = Math.max(mostZips, ++open);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    if (zipped) open--;
    return github.fetch(input, init);
  }) as typeof fetch;
  const api = githubApi({
    url: 'https://api.test',
    token: 't',
    budgetMs,
    fetch: slow,
    now: Date.now,
  });
  const result = await searchHistories(api, { ...context, ...change }, keys, {
    generation,
    maxBytes: 100_000,
  });
  const found = result.found.get(keyName(jobKey, generation)) as Found;
  return {
    result,
    found,
    requests: github.requests,
    runs: found.histories.flatMap((h) => h.records.map((r) => Number(r.key.runId))),
    messages: historyMessages(result, found, 14),
    zips: github.requests.filter((r) => r.endsWith('/zip')).length,
    mostZips,
  };
}

describe('which histories are read', () => {
  test('stops after 5 runs with a full history, newest first', async () => {
    const runs = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((n) => saved(n)));
    const { runs: read, messages, zips, mostZips } = await search({ runs }, {}, [jobKey], 5000, 5);
    expect(read).toEqual([8, 7, 6, 5, 4]);
    expect(messages).toEqual([]);
    expect([zips, mostZips]).toEqual([5, 5]);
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
      files: { [fileName(jobKey, 1)]: '{' },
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
      files: { [fileName(jobKey, 1)]: 'x'.repeat(500_000) },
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
      files: { [fileName(jobKey, 1)]: '{"v":2}\n' },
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
      /^history unavailable: GitHub answered 403 .*will be added later.*github-action\.md#setups/,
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

// A default branch of 200 commits, so that `c150` is on it and older than the newest 100.
const COMMITS = Array.from({ length: 200 }, (_, i) => `c${i}`);
const compares = (requests: string[]) => requests.filter((r) => r.startsWith('compare/'));
const answers = (status: number, commit: string) => (path: string) =>
  path.includes(`/compare/${commit}...`) ? new Response('{"message":"no"}', { status }) : null;
/** Runs `first` to `first + count - 1`, each with a full history of a commit that was removed. */
const removed = (first: number, count: number) =>
  Promise.all(
    Array.from({ length: count }, (_, i) => saved(first + i, { head_sha: `gone${first + i}` })),
  );
const recordsOnly = (first: number, count: number, head_sha: string) =>
  Promise.all(
    Array.from({ length: count }, async (_, i) => ({
      id: first + i,
      head_sha,
      artifacts: [artifact(recordOnly(await record(first + i, { sha: head_sha }), 1))],
    })),
  );

describe('a check of the commit that fails is not an answer', () => {
  test.each([502, 429])('a compare that answers %i never lets a history be replaced', async (s) => {
    const { result, found, messages } = await search({
      commits: COMMITS,
      runs: [await saved(1, { head_sha: 'c150' })],
      fail: answers(s, 'c150'),
    });
    expect(mayReplace(result, found)).toBe(false);
    expect(result.warnings).toEqual([
      expect.stringMatching(
        new RegExp(`^a history of run 1 was skipped: its commit could not be checked: .*${s}`),
      ),
    ]);
    expect(messages).toEqual([
      'history unavailable: none of the histories found could be read. This run was saved and will be added later',
    ]);
  });

  test('the run then uploads only its own record', async () => {
    const { state } = await write({
      commits: [HEAD, ...COMMITS],
      runs: [await saved(1, { head_sha: 'c150' })],
      fail: answers(502, 'c150'),
    });
    expect(state).toBe('record-only');
  });

  test('a history that was read is still added to when another commit is not known', async () => {
    const { result, found, runs } = await search({
      commits: COMMITS,
      runs: [await saved(1, { head_sha: 'c150' }), await saved(2, { head_sha: 'c0' })],
      fail: answers(502, 'c150'),
    });
    expect([runs, mayReplace(result, found)]).toEqual([[2], true]);
  });

  test('a compare that answers 404 is a removed commit', async () => {
    const { result, found } = await search({
      commits: COMMITS,
      runs: [await saved(1, { head_sha: 'gone1' })],
      fail: answers(404, 'gone1'),
    });
    expect([result.warnings, mayReplace(result, found)]).toEqual([[], true]);
  });
});

describe('which commits are compared', () => {
  test('6 removed commits: a new history starts, and it says why', async () => {
    const { result, found, messages } = await search({
      commits: COMMITS,
      runs: await removed(1, 6),
    });
    expect(mayReplace(result, found)).toBe(true);
    expect(messages).toEqual([
      'the commits of 6 runs with a history are no longer on master, starting a new one',
    ]);
  });

  test('one 502 among them: record-only', async () => {
    const { result, found } = await search({
      commits: COMMITS,
      runs: await removed(1, 6),
      fail: answers(502, 'gone3'),
    });
    expect(mayReplace(result, found)).toBe(false);
  });

  test('6 removed ones before 1 that is on the branch but older than 100 commits', async () => {
    const { runs } = await search({
      commits: COMMITS,
      runs: [await saved(1, { head_sha: 'c150' }), ...(await removed(2, 6))],
    });
    expect(runs).toEqual([1]);
  });

  test('at most 20 while no full history is read', async () => {
    const { requests } = await search({ commits: COMMITS, runs: await removed(1, 25) });
    expect(compares(requests)).toHaveLength(20);
  });

  test('at most 5 once one full history is read', async () => {
    const { requests } = await search({
      commits: COMMITS,
      runs: [...(await removed(1, 12)), await saved(13, { head_sha: 'c0' })],
    });
    expect(compares(requests)).toHaveLength(5);
  });

  test('up to 5 at a time', async () => {
    const github = fakeGitHub({ commits: COMMITS, runs: await removed(1, 12) });
    let open = 0;
    let most = 0;
    const api = githubApi({
      url: 'https://api.test',
      token: 't',
      budgetMs: 5000,
      now: Date.now,
      fetch: (async (input: string, init?: RequestInit) => {
        if (!input.includes('/compare/')) return github.fetch(input, init);
        most = Math.max(most, ++open);
        await new Promise((resolve) => setTimeout(resolve, 20));
        open--;
        return github.fetch(input, init);
      }) as typeof fetch,
    });
    await searchHistories(api, context, [jobKey], { generation: 1, maxBytes: 100_000 });
    expect(most).toBe(5);
  });

  test('a run with only a record does not use one up', async () => {
    const { runs, requests } = await search({
      commits: COMMITS,
      runs: [
        await saved(1, { head_sha: 'c150' }),
        await saved(2, { head_sha: 'c151' }),
        ...(await Promise.all([3, 4, 5, 6, 7, 8].map((n) => recordsOnly(n, 1, `c16${n}`)))).flat(),
      ],
    });
    expect(runs.sort()).toEqual([1, 2]);
    expect(compares(requests).map((r) => r.slice(8, 12))).toEqual(['c151', 'c150']);
  });
});

test('a record that a full history does not hold is read, with no second compare', async () => {
  const at = { sha: 'c150' };
  const history = full(await record(1, at));
  const held = artifact(recordOnly(await record(1, at), 1));
  const missing = artifact(recordOnly(await record(2, at), 1));
  const { runs, requests } = await search({
    commits: COMMITS,
    runs: [{ id: 1, head_sha: 'c150', artifacts: [artifact(history), held, missing] }],
  });
  expect(runs.sort()).toEqual([1, 2]);
  expect(requests.filter((r) => r.endsWith('/zip'))).toHaveLength(2);
  expect(compares(requests)).toHaveLength(1);
});

/** Runs that show nothing of the key: their only artifact has expired, of another environment. */
const without = async (first: number, count: number) => {
  const other = { ...jobKey, environment: '{"node":"18"}' };
  const gone = { ...artifact(recordOnly(await record(1, { of: other }), 1)), expired: true };
  return Array.from({ length: count }, (_, i) => ({ id: first + i, artifacts: [gone] }));
};
const listingHangs = (run: number) => (p: string) =>
  p.endsWith(`/actions/runs/${run}/artifacts`) ? ('hang' as const) : null;

describe('a new history after a time limit', () => {
  const timedOut = async (runs: FakeRun[]) => {
    const { result, found } = await search({ runs, fail: listingHangs(1) }, {}, [jobKey], 2000);
    expect([result.failed?.kind, result.looked >= 20]).toEqual(['timeout', true]);
    return mayReplace(result, found);
  };

  test('starts when 20 runs did not show the key', async () => {
    expect(await timedOut(await without(1, 30))).toBe(true);
  });

  test('does not start while the key still has records in the runs', async () => {
    expect(await timedOut(await recordsOnly(1, 30, HEAD))).toBe(false);
  });

  test('is not announced where a newer flakeverdict wrote a history', async () => {
    const newer = {
      name: artifactName('history', key, 1, 'ab'),
      files: { [fileName(jobKey, 1)]: '{"v":2}\n' },
    };
    const runs = [...(await without(2, 34)), { id: 40, artifacts: [newer] }];
    const { result, found, messages } = await search(
      { runs, fail: listingHangs(2) },
      {},
      [jobKey],
      2000,
    );
    expect([result.failed?.kind, mayReplace(result, found)]).toEqual(['timeout', false]);
    expect(messages.join('\n')).not.toContain('starting a new one');
  });

  test('needs every full history that was seen to be readable', async () => {
    const damaged = {
      name: artifactName('history', 'all', 1, 'ab'),
      files: { [fileName(jobKey, 1)]: '{' },
    };
    expect(await timedOut([...(await without(1, 29)), { id: 30, artifacts: [damaged] }])).toBe(
      false,
    );
  });
});

test('a download of a full history that runs out of time counts as one that could not be read', async () => {
  const runs = [...(await recordsOnly(1, 29, HEAD)), await saved(30)];
  const { found } = await search(
    { runs, fail: (p) => (p.endsWith('/zip') ? 'hang' : null) },
    {},
    [jobKey],
    2000,
  );
  expect(found.unreadable).toBe(1);
});

describe('a run that can not write the history', () => {
  const pull = { event: 'pull_request', ref: 'refs/pull/1/merge' };
  const later = 'The results of this run count for re-runs of this run only';

  test('does not say that it will be added later', async () => {
    const down = await search(
      { fail: (p) => (p.includes('/workflows/') ? new Response('', { status: 502 }) : null) },
      pull,
    );
    expect(down.messages).toEqual([`history unavailable: GitHub answered 502. ${later}`]);
  });

  test('nor when no history that was found can be read', async () => {
    const damaged = {
      name: artifactName('history', key, 1, 'ab'),
      files: { [fileName(jobKey, 1)]: '{' },
    };
    const { messages } = await search({ runs: [{ id: 1, artifacts: [damaged] }] }, pull);
    expect(messages).toEqual([
      `history unavailable: none of the histories found could be read. ${later}`,
    ]);
  });

  test('and does not start a new history', async () => {
    const { messages } = await search({ commits: COMMITS, runs: await removed(1, 2) }, pull);
    expect(messages).toEqual(['the commits of 2 runs with a history are no longer on master']);
  });
});

const added: JobKey = { ...jobKey, environment: '{"os":"windows"}' };
const third: JobKey = { ...jobKey, environment: '{"os":"macos"}' };
const addedName = `job 'test' ({"os":"windows"})`;
/** A report job's history that can not be read at all, so it may hold any key. */
const unreadableAll = () => ({
  name: artifactName('history', 'all', 1, 'ab'),
  files: { [fileName(jobKey, 1)]: 'x'.repeat(500_000) },
});

/** The artifact of a report job: a history file for each job key. */
function allOf(histories: History[]): FakeArtifact {
  const kind = histories.some((history) => history.kind === 'full') ? 'history' : 'run';
  return {
    name: artifactName(kind, 'all', 1, histories[0]?.records[0]?.recordId ?? 'ab'),
    files: Object.fromEntries(histories.map((h) => [fileName(h.jobKey, 1), writeHistory(h)])),
  };
}

/** A run of a matrix with a report job: each test job's record, and what the report job saved. */
async function matrixRun(
  n: number,
  { full: kept = [] as JobKey[], only = [] as JobKey[] },
): Promise<FakeRun> {
  const each = await Promise.all(
    [...kept, ...only].map(async (of) => {
      const id = n * 10 + [jobKey, added, third].indexOf(of);
      return { of, one: await record(n, { of, id }) };
    }),
  );
  const saved = each.map(({ of, one }) => (kept.includes(of) ? full(one) : recordOnly(one, 1)));
  return {
    id: n,
    artifacts: [...each.map(({ one }) => artifact(recordOnly(one, 1))), allOf(saved)],
  };
}
/** Runs `first` to `last`. */
const matrixRuns = (first: number, last: number, keys: Parameters<typeof matrixRun>[1]) =>
  Promise.all(Array.from({ length: last - first + 1 }, (_, i) => matrixRun(first + i, keys)));

/** A search for the old key and the new one, and what it found for `of`. */
async function matrix(repo: Repo, { delayMs = 0, budgetMs = 10_000, keys = [jobKey, added] } = {}) {
  const searched = await search(repo, {}, keys, budgetMs, delayMs);
  const of = (key: JobKey) => {
    const found = searched.result.found.get(keyName(key, 1)) as Found;
    const records = found.histories.flatMap((h) => h.records.map((r) => Number(r.key.runId)));
    return {
      replace: mayReplace(searched.result, found),
      runs: [...new Set(records)].sort((a, b) => b - a),
      full: [...found.full].map(Number),
      messages: historyMessages(searched.result, found, 14),
    };
  };
  return { ...searched, old: of(jobKey), new: of(added), of };
}

describe('a job key that is new, with a report job', () => {
  test('is new after 20 runs that do not show it, and the search stops there', async () => {
    const found = await matrix({ runs: await matrixRuns(1, 40, { full: [jobKey] }) });
    expect(found.result.looked).toBe(20);
    expect(found.new.replace).toBe(true);
    expect(found.new.messages).toEqual([
      `${addedName} is in none of the last 20 runs, starting a new one`,
    ]);
    expect(found.zips).toBeLessThanOrEqual(20);
    expect(found.mostZips).toBeGreaterThan(1);
    expect(found.mostZips).toBeLessThanOrEqual(5);
  });

  test.each([100, 220])(
    'gets a history after 3 runs that were blocked, with those 3 records, at %i ms a request',
    async (delayMs) => {
      const runs = [
        ...(await matrixRuns(1, 60, { full: [jobKey] })),
        ...(await matrixRuns(61, 63, { full: [jobKey], only: [added] })),
      ];
      const start = performance.now();
      const found = await matrix({ runs }, { delayMs });
      const took = ((performance.now() - start) / 1000).toFixed(1);
      console.log(`blocked key at ${delayMs} ms: ${took} s, ${found.zips} downloads`);
      expect([found.new.replace, found.new.runs]).toEqual([true, [63, 62, 61]]);
      expect(found.new.messages).toEqual([
        `no full history of ${addedName}, starting a new one with 3 earlier records`,
      ]);
    },
    60_000,
  );

  test('an old key with 25 record-only runs in front of its full history keeps it', async () => {
    const runs = [
      ...(await matrixRuns(1, 1, { full: [jobKey, added] })),
      ...(await matrixRuns(2, 26, { full: [jobKey], only: [added] })),
    ];
    const found = await matrix({ runs }, { delayMs: 220 });
    expect(found.new.full).toEqual([1]);
    expect(found.new.replace).toBe(true);
  }, 60_000);

  test('an old key that was absent for 10 runs in the middle keeps its history', async () => {
    const runs = [
      ...(await matrixRuns(1, 1, { full: [jobKey, added] })),
      ...(await matrixRuns(2, 11, { full: [jobKey] })),
      ...(await matrixRuns(12, 26, { full: [jobKey], only: [added] })),
    ];
    const found = await matrix({ runs }, { delayMs: 220 });
    expect(found.new.full).toEqual([1]);
  }, 60_000);

  test('every appearance starts the count of 20 again', async () => {
    const runs = [
      ...(await matrixRuns(1, 1, { full: [jobKey, added] })),
      ...(await matrixRuns(2, 11, { full: [jobKey] })),
      ...(await matrixRuns(12, 12, { full: [jobKey], only: [added] })),
      ...(await matrixRuns(13, 22, { full: [jobKey] })),
    ];
    expect((await matrix({ runs })).new.full).toEqual([1]);
  });

  test('an unreadable history within the 20 runs blocks it', async () => {
    const runs = await matrixRuns(1, 30, { full: [jobKey] });
    runs[24] = { id: 25, artifacts: [unreadableAll()] };
    expect((await matrix({ runs })).new.replace).toBe(false);
  });

  test('a commit that can not be checked within the 20 runs blocks it', async () => {
    const runs = await matrixRuns(1, 30, { full: [jobKey] });
    runs[24] = { ...(runs[24] as FakeRun), head_sha: 'c150' };
    const found = await matrix({
      commits: [HEAD, ...COMMITS],
      runs,
      fail: answers(502, 'c150'),
    });
    expect(found.new.replace).toBe(false);
  });

  // The oldest run holds the old key's only full history, so the search for it goes that far.
  const deep = async () => [...(await matrixRuns(2, 31, { full: [third], only: [jobKey] }))];
  const keys = [jobKey, added, third];

  const listingFails = (p: string) =>
    p.endsWith('/actions/runs/1/artifacts') ? new Response('{}', { status: 502 }) : null;

  test.each([
    ['running out of time', listingHangs(1)],
    ['an error of the API', listingFails],
  ])('%s after the 20 runs does not count against it', async (_, fail) => {
    const runs = [...(await matrixRuns(1, 1, { full: [jobKey] })), ...(await deep())];
    const found = await matrix({ runs, fail }, { keys, budgetMs: 2000 });
    expect(found.result.failed).not.toBeNull();
    expect([found.new.replace, found.old.replace]).toEqual([true, false]);
    expect(found.new.messages).toEqual([
      `${addedName} is in none of the last 20 runs, starting a new one`,
    ]);
  });

  test('nor does an unreadable history after them', async () => {
    const runs = [{ id: 1, artifacts: [unreadableAll()] }, ...(await deep())];
    const found = await matrix({ runs }, { keys });
    expect([found.new.replace, found.old.replace]).toEqual([true, false]);
  });

  test('a history that is found for it further back is still used', async () => {
    const runs = [...(await matrixRuns(1, 1, { full: [jobKey, added] })), ...(await deep())];
    expect((await matrix({ runs }, { keys })).new.full).toEqual([1]);
  });

  test('a run that can not write it does not say that a history starts', async () => {
    const { result } = await search(
      { runs: await matrixRuns(1, 20, { full: [jobKey] }) },
      { event: 'pull_request', ref: 'refs/pull/1/merge' },
      [jobKey, added],
    );
    expect(historyMessages(result, result.found.get(keyName(added, 1)) as Found, 14)).toEqual([
      `${addedName} is in none of the last 20 runs`,
    ]);
  });
});

test('records found while there is no full history are read before the time runs out', async () => {
  const { runs } = await search(
    { runs: await recordsOnly(1, 30, HEAD), fail: listingHangs(1) },
    {},
    [jobKey],
    2000,
  );
  // Those of the three groups of runs that were listed in time.
  expect(runs).toHaveLength(20);
});

test('a record that can not be read does not stand for a history', async () => {
  const big = {
    name: artifactName('run', key, 1, 'ab'),
    files: { [fileName(jobKey, 1)]: 'x'.repeat(500_000) },
  };
  const { result, found } = await search({ runs: [{ id: 1, artifacts: [big] }] });
  expect([found.unreadable, mayReplace(result, found)]).toEqual([0, true]);
});

test('a zip with more histories of the job than any matrix has is not read', async () => {
  const [job] = key.split('.');
  const names = Array.from({ length: 1001 }, (_, i) => `${job}.${String(i).padStart(12, '0')}`);
  const many = {
    name: artifactName('history', 'all', 1, 'ab'),
    files: Object.fromEntries(names.map((name) => [`${name}.ndjson`, '{}'])),
  };
  const { result, found } = await search({ runs: [{ id: 1, artifacts: [many] }] });
  expect(result.warnings.join()).toContain('too many histories');
  expect([found.unreadable, mayReplace(result, found)]).toEqual([1, false]);
});

test('a history of a report job that can not be read may hold any key', async () => {
  const { result, found } = await search({ runs: [{ id: 1, artifacts: [unreadableAll()] }] });
  expect([found.unreadable, mayReplace(result, found)]).toEqual([1, false]);
});

// Histories of separate jobs, listed in the same group of runs.
test('a history that was listed and not reached when the time ran out is not replaced', async () => {
  const other = full(await record(5, { of: added }));
  const runs = [
    { id: 5, artifacts: [artifact(other)] },
    ...(await Promise.all([6, 7, 8, 9, 10].map((n) => saved(n)))),
    ...(await without(11, 20)),
  ];
  const found = await matrix(
    { runs, fail: (p) => (p.endsWith('/zip') ? 'hang' : null) },
    { budgetMs: 2000 },
  );
  expect([found.result.failed?.kind, found.result.looked >= 20]).toEqual(['timeout', true]);
  expect([found.new.replace, found.old.replace]).toEqual([false, false]);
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
      expect(basename(file)).toBe(fileName(jobKey, 1));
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

describe('what may not be read or written over', () => {
  const newer = {
    name: artifactName('history', key, 1, 'ab'),
    files: { [fileName(jobKey, 1)]: '{"v":2}\n' },
  };

  test('a newer format is not written over, though an older one was read', async () => {
    const { state } = await write({ runs: [await saved(1), { id: 2, artifacts: [newer] }] });
    expect(state).toBe('record-only');
  });

  test('a history that could not be read is not written over', async () => {
    const damaged = { name: newer.name, files: { [fileName(jobKey, 1)]: '{' } };
    const { state } = await write({ runs: [{ id: 1, artifacts: [damaged] }] });
    expect(state).toBe('record-only');
  });

  test('the run itself is not one of the runs that are searched', async () => {
    const { runs } = await search({ runs: [await saved(9000)] });
    expect(runs).toEqual([]);
  });

  test('another environment of a removed commit is not compared with', async () => {
    const other = { ...jobKey, environment: '{"node":"22"}' };
    const history = full(await record(1, { of: other, sha: 'removed' }));
    const { result } = await search({
      runs: [{ id: 1, head_sha: 'removed', artifacts: [artifact(history)] }],
    });
    expect(result.others).toEqual([]);
  });

  test('only a trusted event writes, also on the default branch', async () => {
    const { state } = await write({}, { event: 'issue_comment' });
    expect(state).toBe('record-only');
  });
});

describe('what a test job sent', () => {
  /** An artifact of the running run, of the job key `of`, with a history of `content`. */
  const sentBy = async (content: NewRecord, of = jobKey) => ({
    name: artifactName('run', keyName(of, 1), 1, 'ab'),
    files: { [fileName(of, 1)]: writeHistory(recordOnly(content, 1)) },
  });
  async function read(...artifacts: FakeArtifact[]) {
    const { fetch } = fakeGitHub({ runs: [{ id: 9000, artifacts }] });
    const api = githubApi({
      url: 'https://api.test',
      token: 't',
      budgetMs: 5000,
      fetch,
      now: Date.now,
    });
    return sentRecords(api, context, { generation: 1, maxBytes: 100_000 });
  }

  test('a record of another run is left out', async () => {
    const { sent } = await read(await sentBy(await record(1)), await sentBy(await record(9000)));
    expect(sent.map((one) => one.record.record.key.runId)).toEqual(['9000']);
  });

  test('a file of another job than its name says is not read', async () => {
    const other = { ...jobKey, job: 'unit-tests' };
    const named = await sentBy(await record(9000, { of: other }), jobKey);
    const { sent, unread, warnings } = await read(named);
    expect([sent, unread]).toEqual([[], 1]);
    expect(warnings).toEqual(['the results of a test job were skipped: it is of another job']);
  });
});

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

describe('what the second review of trust and history found', () => {
  /** A history of another job, larger than this job's limit lets a zip be. */
  const large = () => {
    const other: JobKey = { ...jobKey, job: 'e2e' };
    return {
      name: artifactName('history', keyName(other, 1), 1, 'ab'),
      files: { [fileName(other, 1)]: 'x'.repeat(500_000) },
    };
  };

  test('a history of another job that can not be unpacked does not end the step', async () => {
    const { found } = await search({ runs: [{ id: 1, artifacts: [large()] }] });
    expect(found.histories).toEqual([]);
  });

  test('runs that are running or were cancelled are not among the 20 without the key', async () => {
    const busy = (await without(2, 20)).map((run) => ({ ...run, status: 'in_progress' }));
    const { result, found } = await search(
      { runs: [await saved(1), ...busy], fail: listingHangs(1) },
      {},
      [jobKey],
      2000,
    );
    expect([result.failed?.kind, mayReplace(result, found)]).toEqual(['timeout', false]);
  });

  test('they do not make a project look new either', async () => {
    const busy = Array.from({ length: 25 }, (_, i) => ({
      id: 2 + i,
      conclusion: 'cancelled',
      artifacts: [],
    }));
    const { found } = await search({ runs: [await saved(1), ...busy] });
    expect(found.full.size).toBe(1);
  });

  test('a time limit after fewer than 20 runs without the key starts nothing', async () => {
    const runs = [
      ...(await without(1, 10)),
      ...(await without(11, 5)),
      ...(await recordsOnly(16, 15, HEAD)),
    ];
    const { result, found } = await search({ runs, fail: listingHangs(1) }, {}, [jobKey], 2000);
    expect([result.failed?.kind, result.looked, mayReplace(result, found)]).toEqual([
      'timeout',
      20,
      false,
    ]);
  });

  test('another failure than a time limit starts nothing after 20 runs without the key', async () => {
    const fail = (p: string) =>
      p.endsWith('/actions/runs/1/artifacts') ? new Response('{}', { status: 502 }) : null;
    const { result, found } = await search({ runs: await without(1, 30), fail });
    expect([result.failed === null, mayReplace(result, found)]).toEqual([false, false]);
  });

  test('a compare that is refused is not a commit that was removed', async () => {
    const { result, found } = await search({
      commits: [HEAD, ...COMMITS],
      runs: [await saved(1, { head_sha: 'c150' })],
      fail: answers(403, 'c150'),
    });
    expect([found.removed, mayReplace(result, found)]).toEqual([0, false]);
  });

  test('test jobs beyond the first page of artifacts are read too', async () => {
    const artifacts = await Promise.all(
      Array.from({ length: 105 }, async (_, i) => ({
        name: artifactName('run', key, 1, `${i.toString(16)}-a`),
        files: {
          [fileName(jobKey, 1)]: writeHistory(
            recordOnly(await record(9000, { id: 10_000 + i }), 1),
          ),
        },
      })),
    );
    const { fetch } = fakeGitHub({ runs: [{ id: 9000, artifacts }] });
    const api = githubApi({
      url: 'https://api.test',
      token: 't',
      budgetMs: 30_000,
      fetch,
      now: Date.now,
    });
    const sent = await sentRecords(api, context, { generation: 1, maxBytes: 100_000 });
    expect(sent.sent).toHaveLength(105);
  }, 60_000);
});

describe('a raised history.generation', () => {
  /** 100 runs that wrote histories of generation 1. */
  const old = (run: (n: number) => Promise<FakeRun>) =>
    Promise.all(Array.from({ length: 100 }, (_, i) => run(i + 1)));

  test.each([
    ['one job', (n: number) => saved(n)],
    ['a report job', (n: number) => matrixRun(n, { full: [jobKey] })],
  ])(
    'with %s, starts a clean history in the first run, at 220 ms a request',
    async (_setup, run) => {
      const { result, found } = await search(
        { runs: await old(run) },
        {},
        [jobKey],
        10_000,
        220,
        2,
      );
      expect(result.failed).toBeNull();
      expect([found.histories.length, found.unreadable, mayReplace(result, found)]).toEqual([
        0,
        0,
        true,
      ]);
    },
    60_000,
  );

  test('the key name holds it, so that no artifact of generation 1 shows the key', () => {
    expect(keyName(jobKey, 2)).not.toBe(keyName(jobKey, 1));
    expect(keyName(jobKey, 2).split('.')[1]).toBe(keyName(jobKey, 1).split('.')[1]);
  });
});

describe('a re-run of an older run', () => {
  /** Run 1, run again after runs 2 to 6 saved histories: a failure first, then a pass. */
  const rerun = async (change: Partial<FakeRun>) => {
    const first = await record(1);
    const second = await record(1, { id: 101 });
    const again = {
      ...second,
      record: { ...second.record, key: { ...second.record.key, runAttempt: 2 } },
    };
    const run1 = { id: 1, artifacts: [artifact(full(first, again), 2)], ...change };
    return [run1, ...(await Promise.all([2, 3, 4, 5, 6].map((n) => saved(n))))];
  };
  const attempts = (found: Found) =>
    found.histories
      .flatMap((history) => history.records)
      .filter((r) => r.key.runId === '1')
      .map((r) => r.key.runAttempt);

  test('its history is read first, so its failure and pass reach the shared history', async () => {
    const runs = await rerun({ run_started_at: '2026-12-02T00:00:00Z' });
    const { found } = await search({ runs });
    expect(attempts(found).sort()).toEqual([1, 2]);
  });

  test('a run without that time counts from when it was made', async () => {
    const { found } = await search({ runs: await rerun({}) });
    expect(attempts(found)).toEqual([]);
  });
});

describe('the size limit of an artifact of a report job', () => {
  const others = [
    { ...jobKey, environment: '{"node":"18"}' },
    { ...jobKey, environment: '{"node":"20"}' },
  ];
  /** A report job's history that zips to more than 4 x history-max-size, and less than 3 times that. */
  const large = async () => {
    const one = allOf([full(await record(1))]);
    return { ...one, files: { ...one.files, padding: randomBytes(600_000).toString('base64') } };
  };
  const read = async (keys: JobKey[]) =>
    search({ runs: [{ id: 1, artifacts: [await large()] }] }, {}, keys);

  test('grows with the number of job keys', async () => {
    const { result, found } = await read([jobKey, ...others]);
    expect(result.warnings).toEqual([]);
    expect(found.full.size).toBe(1);
  });

  test('an artifact over it is skipped, with a message that names the limit', async () => {
    const { result, found } = await read([jobKey]);
    expect(found.full.size).toBe(0);
    expect(result.warnings).toEqual([
      'a history of run 1 was skipped: the download is over the size limit of 400000 bytes',
    ]);
  });

  test.each([
    ['a test job', 'run', 15_000_000, 50, 60_000_000],
    ['one job key', 'all', 15_000_000, 1, 60_000_000],
    ['three job keys', 'all', 15_000_000, 3, 180_000_000],
    ['many job keys', 'all', 15_000_000, 100, 256_000_000],
  ])('%s', (_row, key, maxBytes, keys, expected) => {
    expect(zipLimit(key, maxBytes, keys)).toBe(expected);
  });
});

test('a default branch that is not known is said, and not "no history yet"', async () => {
  const { messages } = await search({ runs: [] }, { defaultBranch: null });
  expect(messages).toEqual(['the default branch is not known, so no history was read']);
});

describe('files that are not what their name says', () => {
  const named = (kind: 'history' | 'run', content: string): FakeArtifact => ({
    name: artifactName(kind, key, 1, 'ab'),
    files: { [fileName(jobKey, 1)]: content },
  });

  test('a history of another generation under this key is not one that could not be read', async () => {
    const stale = named('history', writeHistory(full(await record(1))));
    const { result, found } = await search(
      { runs: [{ id: 1, artifacts: [stale] }] },
      {},
      [jobKey],
      5000,
      0,
      1,
    );
    expect(found.unreadable).toBe(0);
    const content = writeHistory(recordOnly(await record(2), 2));
    const newer = { id: 2, artifacts: [named('history', content)] };
    const after = await search({ runs: [newer] });
    expect([after.found.unreadable, after.result.warnings]).toEqual([0, []]);
    expect([result.warnings, mayReplace(after.result, after.found)]).toEqual([[], true]);
  });

  test('a damaged record file is not a history that could not be read', async () => {
    const runs = [{ id: 1, artifacts: [named('run', 'not a history')] }];
    const { result, found } = await search({ runs });
    expect([result.warnings.length, found.unreadable, mayReplace(result, found)]).toEqual([
      1,
      0,
      true,
    ]);
  });

  test('a history of another job under this key is skipped, with a warning', async () => {
    const other = full(await record(1, { of: { ...jobKey, job: 'e2e' } }));
    const runs = [{ id: 1, artifacts: [named('history', writeHistory(other))] }];
    const { result, found } = await search({ runs });
    expect([found.histories, found.unreadable]).toEqual([[], 1]);
    expect(result.warnings).toEqual([expect.stringContaining('a history of run 1 was skipped')]);
  });
});

test('a record of an earlier attempt that could not be downloaded stops the search', async () => {
  const earlier = artifact(recordOnly(await record(9000), 1));
  const runs = [{ id: 9000, artifacts: [earlier] }];
  const fail = (path: string) =>
    path.endsWith('/zip') ? new Response('{}', { status: 429 }) : null;
  const { result, found } = await search({ runs, fail }, { runAttempt: 2 });
  expect([result.failed?.kind, mayReplace(result, found)]).toEqual(['rate-limit', false]);
});
