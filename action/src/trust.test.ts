// Design 8.3: each condition of trust, failing on its own.
import { describe, expect, test } from 'vitest';
import { type Api, ApiError } from './api.js';
import { defaultBranchCommits, type Run, trustedRun } from './trust.js';

const WORKFLOW = '.github/workflows/ci.yml';
const context = { repository: 'o/r', defaultBranch: 'master', workflow: WORKFLOW };

const run = (change: Partial<Run> = {}): Run => ({
  id: 1,
  event: 'push',
  head_branch: 'master',
  head_sha: 'a'.repeat(40),
  path: WORKFLOW,
  status: 'completed',
  conclusion: 'success',
  created_at: '2026-12-20T00:00:00Z',
  head_repository: { full_name: 'o/r' },
  ...change,
});

describe('trustedRun', () => {
  test.each(['push', 'schedule', 'workflow_dispatch'])('trusts a %s run', (event) => {
    expect(trustedRun(run({ event }), context)).toBe(true);
  });

  test.each([
    ['its event is a pull request', { event: 'pull_request' }],
    ['its event is pull_request_target', { event: 'pull_request_target' }],
    ['its branch is another one', { head_branch: 'feature' }],
    ['it has no branch', { head_branch: null }],
    ['its head repository is a fork', { head_repository: { full_name: 'fork/r' } }],
    ['its head repository is gone', { head_repository: null }],
    ['it is of another workflow', { path: '.github/workflows/other.yml' }],
  ])('does not trust a run when %s', (_name, change) => {
    expect(trustedRun(run(change), context)).toBe(false);
  });

  test('reads a path with a ref after it, and a repository in other letters', () => {
    expect(trustedRun(run({ path: `${WORKFLOW}@refs/heads/master` }), context)).toBe(true);
    expect(trustedRun(run({ head_repository: { full_name: 'O/R' } }), context)).toBe(true);
  });

  test('trusts nothing when the default branch or the workflow is not known', () => {
    expect(trustedRun(run(), { ...context, defaultBranch: null })).toBe(false);
    expect(trustedRun(run(), { ...context, workflow: null })).toBe(false);
  });
});

/** A default branch of `length` commits, the newest first. */
function branch(length: number) {
  const commits = Array.from({ length }, (_, i) => `commit-${i}`);
  const paths: string[] = [];
  const api = {
    async get(path: string) {
      paths.push(path);
      if (path.startsWith('/repos/o/r/commits?')) {
        return commits.slice(0, 100).map((sha) => ({ sha }));
      }
      const sha = /compare\/([^.]+)\.\.\./.exec(path)?.[1] as string;
      if (commits.includes(sha)) return { status: 'ahead' };
      throw new ApiError('GitHub answered 404', 'other', 404);
    },
  } as unknown as Api;
  return { commits: defaultBranchCommits(api, context), paths };
}

describe('commits of the default branch', () => {
  test('the last 100 take one request', async () => {
    const { commits, paths } = branch(300);
    expect([await commits.recent('commit-0'), await commits.recent('commit-99')]).toEqual([
      true,
      true,
    ]);
    expect(await commits.recent('commit-100')).toBe(false);
    expect(paths).toEqual(['/repos/o/r/commits?sha=refs%2Fheads%2Fmaster&per_page=100']);
  });

  test('a commit 150 back is found through the compare call', async () => {
    const { commits, paths } = branch(300);
    expect(await commits.compare('commit-150', 5)).toEqual({ on: 'yes' });
    // The full ref: a tag of the same name can't be meant.
    expect(paths).toEqual([
      '/repos/o/r/compare/commit-150...refs%2Fheads%2Fmaster?per_page=1&page=2',
    ]);
  });

  test.each(['diverged', 'behind'])('a commit that is %s is not on the branch', async (status) => {
    const api = { get: async () => ({ status }) } as unknown as Api;
    expect(await defaultBranchCommits(api, context).compare('x', 5)).toEqual({ on: 'no' });
  });

  test('a commit that GitHub does not have is not on the branch', async () => {
    const { commits } = branch(300);
    expect(await commits.compare('nowhere', 5)).toEqual({ on: 'no' });
  });

  test.each([
    ['fails', new ApiError('GitHub answered 502', 'other', 502), 'GitHub answered 502'],
    ['takes too long', new ApiError('GitHub took more than 10 s', 'timeout'), '10 s'],
  ])('a compare call that %s gives no answer', async (_name, error, why) => {
    const api = {
      async get() {
        throw error;
      },
    } as unknown as Api;
    expect(await defaultBranchCommits(api, context).compare('x', 5)).toEqual({
      on: 'unknown',
      why: expect.stringContaining(why),
    });
  });

  test('an answer without a status is no answer', async () => {
    const api = { get: async () => ({}) } as unknown as Api;
    expect(await defaultBranchCommits(api, context).compare('x', 5)).toMatchObject({
      on: 'unknown',
    });
  });

  test('each commit is compared once, and no more of them than asked for', async () => {
    const { commits, paths } = branch(300);
    for (const i of [150, 150, 151]) await commits.compare(`commit-${i}`, 2);
    expect(commits.compare('commit-152', 2)).toBeNull();
    expect(await commits.compare('commit-150', 2)).toEqual({ on: 'yes' });
    expect(paths).toHaveLength(2);
  });

  test('a list that can not be read is an error for the caller', async () => {
    const api = {
      async get() {
        throw new ApiError('GitHub answered 403', 'permission', 403);
      },
    } as unknown as Api;
    await expect(defaultBranchCommits(api, context).recent('x')).rejects.toBeInstanceOf(ApiError);
  });
});
