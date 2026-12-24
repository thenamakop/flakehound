// The table of design 11.6, one row at a time.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { run } from './run.js';
import { type FakeComment, fakeGitHub, fakeRunner, HEAD, type Repo } from './testing.js';

const PASS = '<testcase classname="c" name="adds"/>';
const FAIL = '<testcase classname="c" name="checkout"><failure message="boom-message"/></testcase>';
const RETRIED = '<testcase classname="c" name="adds"><flakyFailure message="x"/></testcase>';
const suite = (...cases: string[]) => `<testsuite name="s">${cases.join('')}</testsuite>`;
const COMMIT = 'abcdef0'.padEnd(40, '1');

let folder: string;
let before: string;
let comments: FakeComment[];

beforeEach(() => {
  before = process.cwd();
  folder = mkdtempSync(join(tmpdir(), 'flakeverdict-'));
  process.chdir(folder);
  vi.stubEnv('GITHUB_SHA', HEAD);
  comments = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.chdir(before);
  rmSync(folder, { recursive: true, force: true });
});

interface Options {
  report?: string;
  status?: string;
  workflow?: string;
  headRepository?: string;
  commit?: string;
  inputs?: Record<string, string>;
  repo?: Repo;
  job?: string;
}

async function pullRequest(options: Options = {}) {
  const { report = suite(PASS, FAIL), status = 'success', workflow = 'ci' } = options;
  writeFileSync('report.xml', report);
  writeFileSync(
    'event.json',
    JSON.stringify({
      repository: { default_branch: 'master' },
      pull_request: {
        number: 7,
        head: {
          sha: options.commit ?? COMMIT,
          repo: { full_name: options.headRepository ?? 'o/r' },
        },
      },
    }),
  );
  const github = fakeGitHub({
    comments,
    job: { started_at: '2026-12-24T11:55:00Z' },
    ...options.repo,
  });
  const runner = fakeRunner(
    {
      reports: 'report.xml',
      'github-token': 't',
      'job-context': `77 ${status}`,
      ...options.inputs,
    },
    {
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_WORKFLOW_REF: `o/r/.github/workflows/${workflow}.yml@refs/pull/7/merge`,
      GITHUB_REF: 'refs/pull/7/merge',
      GITHUB_SHA: HEAD,
      GITHUB_RUN_ID: '42',
      GITHUB_JOB: options.job ?? 'test',
      GITHUB_API_URL: 'https://api.test',
      GITHUB_GRAPHQL_URL: 'https://api.test/graphql',
      GITHUB_SERVER_URL: 'https://github.test',
      RUNNER_TEMP: folder,
    },
  );
  runner.deps.fetch = github.fetch;
  expect(await run(runner.env, runner.deps)).toBe(0);
  return { ...runner, summary: runner.summary(), asked: github.requests };
}

const passing = { report: suite(PASS) };

describe('when a pull request gets a comment', () => {
  test('a failed test: write one, with the commit and the run, and no message', async () => {
    const { summary } = await pullRequest();
    expect(comments).toHaveLength(1);
    const [{ body }] = comments as [FakeComment];
    expect(body).toMatch(/^<!-- flakeverdict:v1 [0-9a-f]{12} -->\n## flakeverdict\n/);
    expect(body).toContain(
      'commit abcdef0, [run 42](https://github.test/o/r/actions/runs/42/attempts/1)',
    );
    expect(body).toContain('checkout');
    expect(body).not.toContain('boom-message');
    expect(summary).toContain('boom-message');
  });

  test('a message that a runner puts into a name stays out of the comment', async () => {
    const problem = `<testsuite name="vitest unhandled errors"><testcase classname="vitest unhandled errors" name="Unhandled Rejection: password=hunter2"><error message="x"/></testcase></testsuite>`;
    const { summary } = await pullRequest({ report: problem, inputs: { dialect: 'vitest' } });
    expect(comments[0]?.body).toContain('vitest unhandled errors');
    expect(comments[0]?.body).not.toContain('hunter2');
    expect(summary).toContain('hunter2');
  });

  test('a failed test and a comment: update it', async () => {
    await pullRequest();
    await pullRequest({ commit: 'f'.repeat(40) });
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain('commit fffffff, ');
  });

  test('two jobs of one workflow keep two comments', async () => {
    await pullRequest();
    await pullRequest({ job: 'e2e' });
    expect(comments).toHaveLength(2);
  });

  test('a comment that only quotes the marker is left as it is', async () => {
    await pullRequest();
    const [first] = comments as [FakeComment];
    first.body = `as shown:\n${first.body}`;
    const quoted = first.body;
    await pullRequest({ commit: 'f'.repeat(40) });
    expect(comments).toHaveLength(2);
    expect(comments[0]?.body).toBe(quoted);
  });

  test('a lookup that failed does not say that there is no comment', async () => {
    await pullRequest();
    const { summary } = await pullRequest({
      repo: {
        fail: (path) => (path.endsWith('/graphql') ? new Response('{}', { status: 502 }) : null),
      },
    });
    expect(summary).toContain('so an older one may be out of date');
  });

  test('a retry that absorbed a failure: write one', async () => {
    await pullRequest({ report: suite(RETRIED) });
    expect(comments).toHaveLength(1);
  });

  test('everything passed and no comment: write nothing', async () => {
    await pullRequest(passing);
    expect(comments).toEqual([]);
  });

  test('everything passed after a failure: one line', async () => {
    await pullRequest();
    await pullRequest(passing);
    expect(comments[0]?.body).toContain('\n\nall tests passing in the latest run\n\ncommit ');
    expect(comments[0]?.body).not.toContain('checkout');
  });

  test.each([
    ['the job has failed', { ...passing, status: 'failure' }],
    ['the job status is not known', { ...passing, status: '' }],
    ['the report can not be read', { report: '<!DOCTYPE x><testsuite/>' }],
    ['there is no report', { ...passing, inputs: { reports: 'none.xml' } }],
    ['the report has no tests', { report: suite() }],
  ])('no failure seen, but %s: the comment is left as it is', async (_name, options) => {
    await pullRequest();
    const old = comments[0]?.body;
    await pullRequest(options);
    expect(comments.map((c) => c.body)).toEqual([old]);
  });

  test('a comment with the marker by someone else is not touched', async () => {
    await pullRequest();
    const [first] = comments as [FakeComment];
    first.own = false;
    const old = first.body;
    comments.unshift({ id: 1, body: 'hello', own: false }, { id: 2, body: 'hi', own: true });
    await pullRequest({ commit: 'f'.repeat(40) });
    expect(first.body).toBe(old);
    expect(comments).toHaveLength(4);
    // The new one is found on the second page, and updated.
    await pullRequest({ commit: 'e'.repeat(40) });
    expect(comments).toHaveLength(4);
    expect(comments[3]?.body).toContain('commit eeeeeee');
  });

  test('two workflows keep two comments, each updated on its own', async () => {
    await pullRequest();
    await pullRequest({ workflow: 'nightly' });
    expect(comments).toHaveLength(2);
    const second = comments[1]?.body;
    await pullRequest({ commit: 'f'.repeat(40) });
    expect(comments).toHaveLength(2);
    expect(comments[0]?.body).toContain('commit fffffff');
    expect(comments[1]?.body).toBe(second);
  });

  test('comment: false', async () => {
    const { asked } = await pullRequest({ inputs: { comment: 'false' } });
    expect(comments).toEqual([]);
    expect(asked).not.toContain('/graphql');
  });
});

describe('when there is no comment, the summary says why', () => {
  const forbidden = () =>
    new Response('{"message":"Resource not accessible by integration"}', { status: 403 });

  test('a pull request from a fork', async () => {
    const { summary, asked } = await pullRequest({ headRepository: 'fork/r' });
    expect(summary).toContain('no comment: a pull request from a fork gets a read-only token');
    expect(asked).not.toContain('/graphql');
    expect(comments).toEqual([]);
  });

  test('no pull-requests: write', async () => {
    const { summary, warnings } = await pullRequest({
      repo: { fail: (path) => (path.includes('/issues/') ? forbidden() : null) },
    });
    expect(summary).toContain('no pull request comment: add pull-requests: write');
    expect(warnings).toContain('no pull request comment: add pull-requests: write');
  });

  test('an update that fails is said at the top of the summary', async () => {
    await pullRequest();
    const { summary } = await pullRequest({
      commit: 'f'.repeat(40),
      repo: { fail: (_path, method) => (method === 'PATCH' ? forbidden() : null) },
    });
    expect(summary).toMatch(
      /^## flakeverdict\n\n\*\*the pull request comment could not be updated; it still describes commit abcdef0\*\*/,
    );
  });
});
