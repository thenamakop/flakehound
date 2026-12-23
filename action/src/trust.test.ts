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

/** A default branch of `length` commits, the newest first; `gone` were force-pushed away. */
function branch(length: number, gone: string[] = []) {
  const commits = Array.from({ length }, (_, i) => `commit-${i}`);
  const paths: string[] = [];
  const api = {
    async get(path: string) {
      paths.push(path);
      if (path.startsWith('/repos/o/r/commits?')) {
        return commits.slice(0, 100).map((sha) => ({ sha }));
      }
      const sha = /compare\/([^.]+)\.\.\.master/.exec(path)?.[1] as string;
      if (commits.includes(sha)) return { status: 'ahead' };
      if (gone.includes(sha)) return { status: 'diverged' };
      throw new ApiError('GitHub answered 404', 'other', 404);
    },
  } as unknown as Api;
  return { onBranch: defaultBranchCommits(api, context), paths };
}

describe('commits of the default branch', () => {
  test('the last 100 take one request', async () => {
    const { onBranch, paths } = branch(300);
    expect([await onBranch('commit-0'), await onBranch('commit-99')]).toEqual([true, true]);
    expect(paths).toEqual(['/repos/o/r/commits?sha=master&per_page=100']);
  });

  test('a commit 150 back is found through the compare call', async () => {
    const { onBranch, paths } = branch(300);
    expect(await onBranch('commit-150')).toBe(true);
    expect(paths[1]).toBe('/repos/o/r/compare/commit-150...master?per_page=1&page=2');
  });

  test('a removed commit is not on the branch', async () => {
    const { onBranch } = branch(300, ['removed']);
    expect(await onBranch('removed')).toBe(false);
  });

  test('a compare call that fails means not on the branch', async () => {
    const { onBranch } = branch(300);
    expect(await onBranch('unknown')).toBe(false);
  });

  test('one search compares at most 5 commits, and each once', async () => {
    const { onBranch, paths } = branch(300);
    for (const i of [150, 150, 151, 152, 153, 154])
      expect(await onBranch(`commit-${i}`)).toBe(true);
    expect(await onBranch('commit-155')).toBe(false);
    expect(paths.filter((p) => p.includes('/compare/'))).toHaveLength(5);
  });

  test('a list that can not be read is an error for the caller', async () => {
    const api = {
      async get() {
        throw new ApiError('GitHub answered 403', 'permission', 403);
      },
    } as unknown as Api;
    await expect(defaultBranchCommits(api, context)('x')).rejects.toBeInstanceOf(ApiError);
  });
});
