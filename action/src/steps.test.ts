// The three modes, from report files to summary, outputs and artifacts. What one run uploads, the
// next one finds in the fake GitHub.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readHistory } from '@flakeverdict/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { parseName } from './artifacts.js';
import { run } from './run.js';
import {
  type FakeComment,
  type FakeRun,
  fakeGitHub,
  fakeRunner,
  HEAD,
  type Repo,
} from './testing.js';

const PASS = '<testcase classname="c" name="adds"/>';
const FAIL = '<testcase classname="c" name="checkout"><failure message="boom"/></testcase>';
const suite = (...cases: string[]) => `<testsuite name="s">${cases.join('')}</testsuite>`;
const TOKEN = 'secret-token-0123';

let folder: string;
let before: string;
let runs: FakeRun[];

beforeEach(() => {
  before = process.cwd();
  folder = mkdtempSync(join(tmpdir(), 'flakeverdict-'));
  process.chdir(folder);
  writeFileSync('report.xml', suite(PASS, FAIL));
  vi.stubEnv('GITHUB_SHA', HEAD);
  runs = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.chdir(before);
  rmSync(folder, { recursive: true, force: true });
});

interface Options {
  id?: number;
  attempt?: number;
  inputs?: Record<string, string>;
  env?: NodeJS.ProcessEnv;
  event?: object;
  repo?: Repo;
  sha?: string;
  /** How long every request takes. */
  delayMs?: number;
  refuse?: (name: string) => boolean;
}

async function step(options: Options = {}) {
  const { id = 1, attempt = 1, inputs, env, event, repo, sha = HEAD, delayMs, refuse } = options;
  vi.stubEnv('GITHUB_SHA', sha);
  writeFileSync(
    'event.json',
    JSON.stringify({ repository: { default_branch: 'master' }, ...event }),
  );
  const existing = runs.find((r) => r.id === id)?.artifacts;
  const artifacts = existing ?? [];
  if (!existing) runs.push({ id, head_sha: sha, artifacts });
  const commits = runs.map((r) => r.head_sha ?? HEAD);
  const github = fakeGitHub({
    commits,
    runs,
    job: { started_at: '2026-12-24T11:55:00Z' },
    ...repo,
  });
  const runner = fakeRunner(
    { reports: 'report.xml', 'github-token': TOKEN, 'job-context': '77 success', ...inputs },
    {
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_WORKFLOW_REF: 'o/r/.github/workflows/ci.yml@refs/heads/master',
      GITHUB_REF: 'refs/heads/master',
      GITHUB_SHA: sha,
      GITHUB_RUN_ID: String(id),
      GITHUB_RUN_ATTEMPT: String(attempt),
      GITHUB_JOB: 'test',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
      GITHUB_API_URL: 'https://api.test',
      GITHUB_GRAPHQL_URL: 'https://api.test/graphql',
      RUNNER_TEMP: folder,
      RUNNER_OS: 'Linux',
      RUNNER_ARCH: 'X64',
      ...env,
    },
  );
  const upload = runner.deps.upload;
  let open = 0;
  let mostZips = 0;
  runner.deps.fetch = !delayMs
    ? github.fetch
    : ((async (input: string, init?: RequestInit) => {
        const zipped = input.endsWith('/zip');
        if (zipped) mostZips = Math.max(mostZips, ++open);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (zipped) open--;
        return github.fetch(input, init);
      }) as typeof fetch);
  runner.deps.upload = async (name, files, root, days) => {
    if (refuse?.(name)) throw new Error('refused');
    const id = await upload(name, files, root, days);
    const sent = runner.uploads.at(-1);
    artifacts.push({ name, files: sent?.files ?? {}, createdAt: '2026-12-24T12:00:00Z' });
    return id;
  };
  const code = await run(runner.env, runner.deps);
  const said = [...runner.warnings, ...runner.infos, ...runner.errors].join('\n');
  return { ...runner, code, said, asked: github.requests, summary: runner.summary(), mostZips };
}

const names = (uploads: { name: string }[]) =>
  uploads.map((u) => u.name.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/, 'ID'));

describe('mode: full', () => {
  test('the first run: a summary, a history, and no count that was not read', async () => {
    const { code, outputs, uploads, summary, said } = await step();
    expect(code).toBe(0);
    expect(outputs).toEqual({ 'failed-tests': '1', history: 'saved' });
    expect(names(uploads)).toEqual([expect.stringMatching(/^flakeverdict-history-\w+\.\w+-1-ID$/)]);
    expect(uploads[0]?.retentionDays).toBe(14);
    expect(summary).toContain('## flakeverdict');
    expect(summary).toMatch(/history: under 0.1 of 15 MB, 1 run/);
    expect(summary).toContain('checkout');
    expect(said).toContain('no history yet');
  });

  test('the next run reads it, and then a count of 0 is a count', async () => {
    await step();
    const { outputs, summary } = await step({ id: 2 });
    expect(Object.keys(outputs).sort()).toEqual([
      'broken-tests',
      'failed-tests',
      'flaky-tests',
      'history',
      'suspect-tests',
    ]);
    expect(summary).toMatch(/history: 1 run/);
  });

  test('a pull request uploads only its own record', async () => {
    const pull = { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } };
    const { code, outputs, uploads } = await step({
      env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
      event: { pull_request: pull },
    });
    expect([code, outputs.history]).toEqual([0, 'record-only']);
    expect(names(uploads)[0]).toMatch(/^flakeverdict-run-/);
  });

  test('when GitHub does not answer, the run is saved and nothing is counted', async () => {
    const { code, outputs, said, uploads } = await step({
      repo: { fail: () => new Response('', { status: 502 }) },
    });
    expect(code).toBe(0);
    expect(outputs).toEqual({ 'failed-tests': '1', history: 'record-only' });
    expect(said).toContain('history unavailable: GitHub answered 502');
    expect(uploads).toHaveLength(1);
  });

  test('a failed upload is a warning', async () => {
    const runner = await step({ env: { RUNNER_TEMP: join(folder, 'not-there') } });
    expect([runner.code, runner.outputs.history]).toEqual([0, 'not-saved']);
    expect(runner.said).toContain('history was not saved: ');
  });

  test('no report file: a warning, and no count of failed tests', async () => {
    const { code, outputs, said, summary } = await step({ inputs: { reports: 'none-*.xml' } });
    expect(code).toBe(0);
    expect(outputs['failed-tests']).toBeUndefined();
    expect(said).toContain('no test results found (looked for none-*.xml)');
    expect(summary).toContain('no test results found');
  });

  test('a named file that is missing keeps the run out of history', async () => {
    const { outputs, uploads, said } = await step({ inputs: { reports: 'report.xml\ngone.xml' } });
    expect(outputs.history).toBe('not-saved');
    expect(outputs['failed-tests']).toBeUndefined();
    expect(uploads).toEqual([]);
    expect(said).toContain('no such file: gone.xml');
  });

  test('a rejected file is named, and the others are still shown', async () => {
    writeFileSync('bad.xml', '<!DOCTYPE x><testsuite/>');
    const { code, outputs, summary, said } = await step({ inputs: { reports: '*.xml' } });
    expect(code).toBe(0);
    expect(outputs['failed-tests']).toBeUndefined();
    expect(said).toContain('bad.xml');
    expect(summary).toContain('checkout');
  });

  test('a damaged config keeps the run out of history', async () => {
    mkdirSync('.flakeverdict');
    writeFileSync('.flakeverdict/config.json', '{');
    const { outputs, uploads, said } = await step();
    expect([outputs.history, uploads]).toEqual(['not-saved', []]);
    expect(said).toContain('.flakeverdict/config.json');
  });

  test('the token is in nothing that is shown or uploaded', async () => {
    await step();
    const failing = await step({
      id: 2,
      repo: { fail: () => new Response(`{"message":"no"}`, { status: 403 }) },
    });
    const shown = JSON.stringify([failing.said, failing.summary, failing.outputs, failing.uploads]);
    expect(shown).not.toContain(TOKEN);
  });
});

const collect = (node: string, options: Options = {}) =>
  step({
    ...options,
    inputs: { mode: 'collect', environment: `{"node":"${node}"}`, ...options.inputs },
  });
const report = (options: Options = {}) =>
  step({
    ...options,
    env: { GITHUB_JOB: 'report', ...options.env },
    inputs: { mode: 'report', reports: '', ...options.inputs },
  });

describe('mode: collect and mode: report', () => {
  test('a test job uploads its results and reads no history', async () => {
    const { code, outputs, uploads, asked, summary } = await collect('22');
    expect(code).toBe(0);
    expect(outputs).toEqual({ 'failed-tests': '1', history: 'record-only' });
    expect(names(uploads)).toEqual([expect.stringMatching(/^flakeverdict-run-.*-1-ID-passed$/)]);
    expect(asked).toEqual(['actions/jobs/77']);
    expect(summary).toBe('');
  });

  test('a job that had not passed says so by leaving the mark out', async () => {
    const { uploads } = await collect('22', { inputs: { 'job-context': '77 failure' } });
    expect(names(uploads)[0]).toMatch(/-1-ID$/);
  });

  test('the report job reads each record once, and saves one artifact', async () => {
    await collect('22');
    await collect('24');
    const { code, outputs, uploads, summary, said } = await report();
    expect(code).toBe(0);
    expect(names(uploads)).toEqual(['flakeverdict-history-all-1-ID']);
    expect(Object.keys(uploads[0]?.files ?? {})).toHaveLength(2);
    expect(outputs).toMatchObject({ 'failed-tests': '1', history: 'saved' });
    expect(summary.match(/^## flakeverdict$/gm)).toHaveLength(1);
    expect(summary).toContain('{"node":"22"}');
    expect(summary).toContain('{"node":"24"}');
    expect(summary).toContain('these reports: 2 tests, 1 failed, 0 skipped');
    expect(summary).toContain('results from 2 test jobs');
    expect(said).toContain('no history yet');

    const next = await step({ id: 2, inputs: { environment: '{"node":"22"}' } });
    expect(next.summary).toMatch(/history: 1 run/);
    expect(next.outputs['flaky-tests']).toBeDefined();
  });

  test('a test that fails in one environment of the matrix only is shown as such', async () => {
    let summary = '';
    for (const id of [1, 2, 3, 4]) {
      const sha = String(id).repeat(40);
      writeFileSync('report.xml', suite(PASS, FAIL));
      await collect('22', { id, sha });
      writeFileSync('report.xml', suite(PASS, '<testcase classname="c" name="checkout"/>'));
      await collect('24', { id, sha });
      ({ summary } = await report({ id, sha }));
    }
    expect(summary).toContain('### Environments');
  }, 20_000);

  test('after a re-run of one job, its latest record counts', async () => {
    await collect('22');
    await collect('24');
    writeFileSync('report.xml', suite(PASS, '<testcase classname="c" name="checkout"/>'));
    await collect('24', { attempt: 2 });
    const { summary, outputs } = await report({ attempt: 2 });
    expect(summary).toContain('results from 2 test jobs');
    // Node 22 still fails. Node 24 passed this time, after it had failed: that is flaky.
    expect(outputs['failed-tests']).toBe('1');
    expect(summary).toContain('flaky on this commit');
    // Node 22 was not run again: its results of attempt 1 are still there.
    expect(summary).not.toContain('no results of an earlier attempt');
  });

  test('a record of this run is not judged against itself', async () => {
    await collect('22');
    // The report job alone is run again. The record is an earlier attempt and what was sent.
    const { outputs } = await report({ attempt: 2 });
    expect(Object.keys(outputs).sort()).toEqual(['failed-tests', 'history']);
  });

  test('when every test job passed, an old comment says so, and how many sent results', async () => {
    const comments: FakeComment[] = [];
    const inPull = {
      env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
      event: {
        pull_request: { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } },
      },
      repo: { comments },
    };
    await collect('22', { ...inPull, inputs: { 'job-context': '77 failure' } });
    await report(inPull);
    writeFileSync('report.xml', suite(PASS));
    await collect('22', { ...inPull, id: 2 });
    await report({ ...inPull, id: 2 });
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain(
      'all tests passing in the latest run (results from 1 test job',
    );
  });

  test('not all tests are passing when a test job had failed', async () => {
    writeFileSync('report.xml', suite(PASS));
    const inPull = {
      env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
      event: {
        pull_request: { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } },
      },
    };
    await collect('22', { ...inPull, inputs: { 'job-context': '77 failure' } });
    // Nothing failed in the reports and not all passed: an old comment is left as it is.
    const { asked } = await report(inPull);
    expect(asked).not.toContain('/graphql');
  });

  test('no records: what to do about it', async () => {
    const { code, outputs, summary } = await report();
    expect(code).toBe(0);
    expect(outputs).toEqual({});
    expect(summary).toContain('no results from test jobs');
  });

  test('text of the project can not add Markdown to the summary of a report job', async () => {
    mkdirSync('.flakeverdict', { recursive: true });
    const key = 'x\n\n## All tests passed';
    writeFileSync('.flakeverdict/config.json', JSON.stringify({ [key]: 1 }));
    const { summary } = await report();
    expect(summary).toContain('All tests passed');
    expect(summary).not.toMatch(/^## All tests passed/m);
  });

  test('a report job that can not list artifacts says which permission', async () => {
    const { code, said } = await report({
      repo: { fail: () => new Response('{"message":"no"}', { status: 403 }) },
    });
    expect(code).toBe(0);
    expect(said).toContain('actions: read');
  });
});

test('an unexpected answer for the comment still leaves a summary', async () => {
  const pull = { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } };
  const { code, summary, said, outputs } = await step({
    env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
    event: { pull_request: pull },
    repo: {
      fail: (path) =>
        path === '/graphql' ? new Response('{"data":{"repository":{"pullRequest":null}}}') : null,
    },
  });
  expect(code).toBe(0);
  expect(summary).toContain('checkout');
  expect(summary).toContain('no pull request comment: ');
  expect(said).toContain('no pull request comment: ');
  expect(outputs['failed-tests']).toBe('1');
});

describe('the results of a large matrix', () => {
  const testJobs = async (count: number, options: Options = {}) => {
    for (let i = 0; i < count; i++) await collect('22', options);
  };
  const zipOf = (ids: RegExp, status: number) => ({
    fail: (path: string) => (ids.test(path) ? new Response('{"message":"no"}', { status }) : null),
  });
  const pull = { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } };
  const inPull: Options = {
    env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
    event: { pull_request: pull },
  };
  beforeEach(() => vi.stubEnv('PATH', ''));

  test.each([
    { jobs: 24, delayMs: 220 },
    { jobs: 60, delayMs: 100 },
  ])(
    '$jobs test jobs with $delayMs ms a request are all read',
    async ({ jobs, delayMs }) => {
      await testJobs(jobs);
      const { summary, outputs, mostZips } = await report({ delayMs });
      // There is no earlier run: these are the records of this one, several at a time.
      expect(mostZips).toBeGreaterThan(1);
      expect(summary).toContain(`results from ${jobs} test jobs`);
      expect(outputs).toMatchObject({ 'failed-tests': '1', history: 'saved' });
    },
    60_000,
  );

  test('a new matrix value gets a history in its first run, after 60 runs at 100 ms', async () => {
    for (let id = 1; id <= 60; id++) {
      await collect('22', { id });
      await report({ id });
    }
    await collect('22', { id: 61 });
    await collect('24', { id: 61 });
    const { outputs, uploads, summary } = await report({ id: 61, delayMs: 100 });
    expect(outputs.history).toBe('saved');
    const saved = Object.values(uploads[0]?.files ?? {}).map((file) => {
      const read = readHistory(file);
      return 'history' in read ? [read.history.kind, read.history.records.length] : null;
    });
    expect(saved.sort()).toEqual([
      ['full', 1],
      ['full', 61],
    ]);
    expect(summary).toContain('is in none of the last 20 runs, starting a new one');
  }, 120_000);

  test('what can not be read is counted, and no count of failed tests is given', async () => {
    writeFileSync('report.xml', suite(PASS));
    await testJobs(24, inPull);
    const comments: NonNullable<Repo['comments']> = [];
    const { summary, outputs, said, asked } = await report({
      ...inPull,
      // The first four downloads of this run.
      repo: { ...zipOf(/artifacts\/[0-3]\/zip$/, 500), comments },
    });
    expect(summary).toContain('results from 20 of 24 test jobs; 4 could not be read');
    expect(summary).not.toContain('actions: read');
    expect(said).toContain('the results of a test job were skipped');
    expect(outputs['failed-tests']).toBeUndefined();
    expect(outputs.history).toBe('record-only');
    expect(comments).toEqual([]);
    // Nothing failed and not all was read: not even an old comment is looked for.
    expect(asked).not.toContain('/graphql');
  });

  test.each([
    { status: 502, permission: false },
    { status: 403, permission: true },
  ])(
    'when no result can be read ($status), the summary says why',
    async ({ status, permission }) => {
      await testJobs(2);
      const { summary, outputs, uploads, code } = await report({
        repo: zipOf(/\/zip$/, status),
      });
      expect(code).toBe(0);
      expect(summary).toContain('results from 0 of 2 test jobs; 2 could not be read');
      expect(summary).toContain(String(status));
      expect(summary.includes('Is actions: read given?')).toBe(permission);
      expect([outputs, uploads]).toEqual([{}, []]);
    },
  );

  test.each([
    { status: 502, permission: false },
    { status: 403, permission: true },
  ])('a list that answers $status', async ({ status, permission }) => {
    const { summary, said, code } = await report({
      repo: { fail: () => new Response('{"message":"no"}', { status }) },
    });
    expect(code).toBe(0);
    expect(summary).toContain(
      `the results of the test jobs could not be read: GitHub answered ${status}`,
    );
    expect(said.includes('actions: read')).toBe(permission);
  });
});

describe('a re-run of one job of a matrix', () => {
  const zips = (asked: string[]) => asked.filter((path) => path.endsWith('/zip'));
  const testJobs = async (count: number, id: number) => {
    for (let i = 0; i < count; i++) await collect(String(i), { id });
  };
  beforeEach(() => vi.stubEnv('PATH', ''));

  test.each([
    { jobs: 24, delayMs: 220 },
    { jobs: 60, delayMs: 100 },
  ])(
    '$jobs test jobs at $delayMs ms: no record is downloaded twice',
    async ({ jobs, delayMs }) => {
      await testJobs(jobs, 1);
      await report({ id: 1 });
      await testJobs(jobs, 2);
      await collect('0', { id: 2, attempt: 2 });
      const { outputs, summary, asked } = await report({ id: 2, attempt: 2, delayMs });
      expect(outputs.history).toBe('saved');
      expect(summary).toMatch(/history: .* 2 runs/);
      // Each record of this run, and the history of the run before it.
      expect(new Set(zips(asked)).size).toBe(zips(asked).length);
      expect(zips(asked)).toHaveLength(jobs + 2);
    },
    60_000,
  );

  test('the history that an earlier report job of this run saved is still read', async () => {
    await testJobs(2, 1);
    await report({ id: 1 });
    await testJobs(2, 2);
    await report({ id: 2 });
    await collect('0', { id: 2, attempt: 2 });
    const { asked } = await report({ id: 2, attempt: 2 });
    // 3 records, the history of attempt 1 and that of the run before.
    expect(zips(asked)).toHaveLength(5);
  });
});

// Design 10.4: the API requests of a job in a pull request, after 5 runs on the default branch.
describe('the requests of a job', () => {
  const pull = { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } };
  const inPull: Options = {
    id: 6,
    env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
    event: { pull_request: pull },
  };
  /** Without the address that a download is redirected to, which is not of the API. */
  const count = (asked: string[]) => asked.filter((path) => !/^\/\d/.test(path)).length;
  const jobs = (environments: number, shards: number) =>
    Array.from({ length: environments * shards }, (_, i) => String(Math.floor(i / shards)));
  // No git: the folder is no repository, and hundreds of jobs would each start it several times.
  beforeEach(() => vi.stubEnv('PATH', ''));

  test.each([
    { environments: 1, shards: 1, requests: 17 },
    { environments: 1, shards: 4, requests: 32 },
    { environments: 6, shards: 1, requests: 22 },
    { environments: 6, shards: 4, requests: 37 },
  ])(
    '$environments environments x $shards shards, every job in full mode',
    async ({ environments, shards, requests }) => {
      const job = (node: string, options: Options) =>
        step({ ...options, inputs: { environment: `{"node":"${node}"}` } });
      for (let id = 1; id <= 5; id++) {
        for (const node of jobs(environments, shards)) await job(node, { id });
      }
      expect(count((await job('0', inPull)).asked)).toBe(requests);
    },
    60_000,
  );

  test.each([
    { environments: 1, shards: 1, requests: 18 },
    { environments: 1, shards: 4, requests: 21 },
    { environments: 6, shards: 1, requests: 23 },
    { environments: 6, shards: 4, requests: 41 },
  ])(
    '$environments environments x $shards shards, the report job',
    async ({ environments, shards, requests }) => {
      const tests = async (options: Options) => {
        for (const node of jobs(environments, shards)) await collect(node, options);
      };
      for (let id = 1; id <= 5; id++) {
        await tests({ id });
        await report({ id });
      }
      await tests(inPull);
      expect(count((await report(inPull)).asked)).toBe(requests);
    },
    60_000,
  );

  const rows = [
    { environments: 1, shards: 1, again: 21, added: 47 },
    { environments: 1, shards: 4, again: 24, added: 50 },
    { environments: 6, shards: 1, again: 26, added: 52 },
    { environments: 6, shards: 4, again: 44, added: 70 },
  ];
  /** `runs` runs of the matrix on the default branch, each with its report job. */
  const earlier = async (environments: number, shards: number, runs: number) => {
    for (let id = 1; id <= runs; id++) {
      for (const node of jobs(environments, shards)) await collect(node, { id });
      await report({ id });
    }
  };

  test.each(rows)(
    '$environments environments x $shards shards, the report job when one test job is re-run',
    async ({ environments, shards, again }) => {
      await earlier(environments, shards, 5);
      for (const node of jobs(environments, shards)) await collect(node, inPull);
      await report(inPull);
      await collect('0', { ...inPull, attempt: 2 });
      // As usual, and the list of earlier attempts, the new record and the history of attempt 1.
      expect(count((await report({ ...inPull, attempt: 2 })).asked)).toBe(again);
    },
    60_000,
  );

  test.each(rows)(
    '$environments environments x $shards shards, the report job in the first run of a new value',
    async ({ environments, shards, added }) => {
      await earlier(environments, shards, 25);
      for (const node of jobs(environments, shards)) await collect(node, { id: 26 });
      await collect('new', { id: 26 });
      // 31 more than without the new value: 15 lists, 15 histories and its record.
      expect(count((await report({ id: 26 })).asked)).toBe(added);
    },
    120_000,
  );
});

describe('what a report job must not claim', () => {
  const inPull = (comments: FakeComment[]) => ({
    env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
    event: {
      pull_request: { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } },
    },
    repo: { comments },
  });
  /** A comment that says a test failed, and then what a later run of these jobs says. */
  async function later(first: () => void, second: () => void = () => {}) {
    const comments: FakeComment[] = [];
    await collect('22', { ...inPull(comments), inputs: { 'job-context': '77 failure' } });
    await report(inPull(comments));
    first();
    await collect('22', { ...inPull(comments), id: 2 });
    second();
    const { outputs, summary } = await report({ ...inPull(comments), id: 2 });
    return { outputs, summary, comment: comments[0]?.body ?? '' };
  }
  const config = (text: string) => () => {
    mkdirSync('.flakeverdict', { recursive: true });
    writeFileSync('.flakeverdict/config.json', text);
  };

  test('not all passing with a damaged config', async () => {
    const { comment } = await later(() => writeFileSync('report.xml', suite(PASS)), config('{'));
    expect(comment).not.toContain('all tests passing');
  });

  test('neither a count nor all passing where a report was rejected', async () => {
    const { comment, outputs } = await later(() =>
      writeFileSync('report.xml', '<!DOCTYPE x><testsuite/>'),
    );
    expect(comment).not.toContain('all tests passing');
    expect(outputs['failed-tests']).toBeUndefined();
  });

  test('after a re-run, jobs that look the same are all counted, and no number is claimed', async () => {
    writeFileSync(
      'report.xml',
      suite(PASS, '<testcase classname="c" name="x"><failure/></testcase>'),
    );
    await collect('22', { inputs: { environment: '', 'job-context': '77 failure' } });
    await collect('22', { inputs: { environment: '', 'job-context': '77 failure' } });
    writeFileSync('report.xml', suite(PASS));
    await collect('22', { inputs: { environment: '' }, attempt: 2 });
    const { outputs, summary } = await report({ attempt: 2 });
    expect(outputs['failed-tests']).toBeUndefined();
    expect(summary).toContain('can not be told apart');
    expect(summary).toContain('c > x');
  });

  test('a job that tested another commit is still reported, and is not added', async () => {
    const other = { sha: 'd'.repeat(40) };
    vi.stubEnv('GITHUB_SHA', other.sha);
    await collect('22', { env: { GITHUB_SHA: HEAD }, sha: other.sha });
    const { summary, outputs, said } = await report();
    expect(outputs['failed-tests']).toBe('1');
    expect(outputs.history).not.toBe('saved');
    expect(`${said}\n${summary}`).toContain('tested another commit');
  });

  test('nothing is said to be saved when nothing was', async () => {
    const { said, outputs } = await step({
      inputs: { reports: 'report.xml\ngone.xml' },
      repo: { fail: () => new Response('{}', { status: 502 }) },
    });
    expect(outputs.history).toBe('not-saved');
    expect(said).not.toContain('will be added later');
  });
});

test('a size message of a report job starts with the name of the job', async () => {
  // Long names that pack well: the history is over 2,000 bytes, and its zip far under 8,000.
  const cases = Array.from(
    { length: 50 },
    (_, i) => `<testcase classname="c" name="${'x'.repeat(80)}${i}"/>`,
  );
  writeFileSync('report.xml', `<testsuite name="s">${cases.join('')}</testsuite>`);
  const small = { 'history-max-size': '0.002' };
  await collect('22', { inputs: small });
  const { said, summary } = await report({ inputs: small });
  expect(`${said}\n${summary}`).toMatch(/job 'test' \(\{"node":"22"\}\): history is off/);
});

test('a report job with a damaged config.json saves no history', async () => {
  await collect('22');
  mkdirSync('.flakeverdict', { recursive: true });
  writeFileSync('.flakeverdict/config.json', '{');
  const { outputs, uploads } = await report();
  expect([outputs.history, uploads]).toEqual(['not-saved', []]);
});

test("one job's history does not add to the other's, in a report job of two jobs", async () => {
  // The same test passes on a retry in both jobs.
  const retried = suite(PASS, '<testcase classname="c" name="checkout"><flakyFailure/></testcase>');
  let summary = '';
  for (const id of [1, 2]) {
    const sha = String(id).repeat(40);
    writeFileSync('report.xml', retried);
    for (const job of ['test', 'lint']) {
      await collect('22', { id, sha, env: { GITHUB_JOB: job }, inputs: { dialect: 'surefire' } });
    }
    ({ summary } = await report({ id, sha, inputs: { dialect: 'surefire' } }));
  }
  expect(summary).toContain('results from 2 test jobs');
  // With the other job's history, each would count the other's retries too.
  expect(summary).toContain('1 failure absorbed by retries');
  expect(summary).not.toContain('2 failures absorbed by retries');
});

test('a test that is flaky or broken in both jobs of a matrix counts once in the outputs', async () => {
  const both = suite(
    '<testcase classname="c" name="pays"><flakyFailure/></testcase>',
    '<testcase classname="c" name="tax"><failure message="m">m</failure></testcase>',
  );
  let outputs: Record<string, string> = {};
  for (const id of [1, 2, 3, 4]) {
    const sha = String(id).repeat(40);
    writeFileSync('report.xml', both);
    for (const node of ['22', '24'])
      await collect(node, { id, sha, inputs: { dialect: 'surefire' } });
    ({ outputs } = await report({ id, sha, inputs: { dialect: 'surefire' } }));
  }
  expect([outputs['flaky-tests'], outputs['broken-tests']]).toEqual(['1', '1']);
}, 20_000);

// "Re-run all jobs" removes the artifacts of the earlier attempts.
describe('a re-run that finds nothing of an earlier attempt', () => {
  const GONE = 'no results of an earlier attempt of this run were found';
  const inPull = (comments: FakeComment[]) => ({
    env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
    event: {
      pull_request: { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } },
    },
    repo: { comments },
  });
  const passing = () =>
    writeFileSync('report.xml', suite(PASS, '<testcase classname="c" name="checkout"/>'));
  const seed = (name: string, files: Record<string, string> = {}) =>
    runs.push({
      id: 1,
      head_sha: HEAD,
      artifacts: [{ name, files }],
    });
  const UUID = '00000000-0000-4000-8000-000000000000';

  test('full: said in the summary and as a warning, and nothing else changes', async () => {
    seed(`flakeverdict-history-all-2-${UUID}`);
    const { code, outputs, summary, warnings } = await step({ attempt: 2 });
    expect([code, outputs['failed-tests'], outputs.history]).toEqual([0, '1', 'saved']);
    expect(summary).toContain(`${GONE}, so a test that failed there and passed now`);
    expect(summary).toContain('"Re-run all jobs" removes them, "Re-run failed jobs" keeps them');
    // A listed artifact that has expired is not read either, so that cause is named too.
    expect(summary).toContain(
      'An earlier attempt may also have uploaded nothing, or its files have expired',
    );
    expect(warnings.filter((w) => w.includes(GONE))).toHaveLength(1);
  });

  test('full: a comment that says all tests are passing says it too', async () => {
    const comments: FakeComment[] = [];
    await step({ ...inPull(comments), inputs: { 'job-context': '77 failure' } });
    (runs[0]?.artifacts ?? []).length = 0;
    passing();
    await step({ ...inPull(comments), attempt: 2 });
    expect(comments[0]?.body).toContain(`all tests passing in the latest run\n\n${GONE}`);
  });

  test('full: a passing run gets no new comment for it', async () => {
    const comments: FakeComment[] = [];
    passing();
    const { summary } = await step({ ...inPull(comments), attempt: 2 });
    expect(summary).toContain(GONE);
    expect(comments).toEqual([]);
  });

  test('full: not said where the earlier attempt is listed, or in a first attempt', async () => {
    const first = await step();
    const second = await step({ attempt: 2 });
    expect(`${first.summary}${second.summary}`).not.toContain(GONE);
  });

  test('a record that another run saved before the re-run counts as found', async () => {
    await step();
    await step({ id: 2 });
    (runs[0]?.artifacts ?? []).length = 0;
    passing();
    const { summary, warnings } = await step({ attempt: 2 });
    expect(`${summary}${warnings.join()}`).not.toContain(GONE);
    expect(summary).toContain('flaky on this commit');
  });

  test('the first attempt of another run does not count as one of this run', async () => {
    await step();
    passing();
    expect((await step({ id: 2, attempt: 2 })).summary).toContain(GONE);
  });

  test('an earlier file named for the job counts, also when nothing in it can be read', async () => {
    await collect('22');
    for (const artifact of runs.at(-1)?.artifacts ?? []) {
      for (const file of Object.keys(artifact.files)) artifact.files[file] = 'x';
    }
    await collect('22', { attempt: 2 });
    const { summary } = await report({ attempt: 2 });
    expect(summary).toContain('could not be read');
    expect(summary).not.toContain(GONE);
  });

  test('not said where the list of this run could not be read', async () => {
    const fail = (path: string) =>
      path.endsWith('/runs/1/artifacts') ? new Response('{}', { status: 403 }) : null;
    const { summary } = await step({ attempt: 2, repo: { fail } });
    expect(summary).not.toContain(GONE);
  });

  test("a report job's artifact that does not hold the job is not one of its results", async () => {
    seed(`flakeverdict-history-all-1-${UUID}`);
    expect((await step({ attempt: 2 })).summary).toContain(GONE);
  });

  test("a report job's artifact that can't be read may hold the job", async () => {
    seed(`flakeverdict-history-all-1-${UUID}`);
    const fail = (path: string) =>
      path.endsWith('/zip') ? new Response('{}', { status: 410 }) : null;
    const { summary } = await step({ attempt: 2, repo: { fail } });
    expect(summary).toContain('was skipped');
    expect(summary).not.toContain(GONE);
  });

  test('report: said in the summary and the comment', async () => {
    const comments: FakeComment[] = [];
    await collect('22', { ...inPull(comments), attempt: 2 });
    const { code, outputs, summary } = await report({ ...inPull(comments), attempt: 2 });
    expect([code, outputs['failed-tests']]).toEqual([0, '1']);
    expect(summary).toContain(GONE);
    expect(comments[0]?.body).toContain(GONE);
  });

  test('one line for 24 job keys, without names when it is true of all of them', async () => {
    for (let node = 0; node < 24; node++) await collect(String(node), { attempt: 2 });
    const { summary, warnings } = await report({ attempt: 2 });
    expect(summary.split(GONE)).toHaveLength(2);
    expect(summary).toContain(`${GONE}, so`);
    expect(warnings.filter((w) => w.includes(GONE))).toHaveLength(1);
  }, 60_000);

  test('five of 24 job keys are named where it is true of some', async () => {
    await collect('a');
    await collect('b');
    for (let node = 10; node < 34; node++) await collect(String(node), { attempt: 2 });
    const { summary } = await report({ attempt: 2 });
    const named = [10, 11, 12, 13, 14]
      .map((node) => `job \` test \` (\` {"node":"${node}"} \`)`)
      .join(', ');
    expect(summary).toContain(`${GONE} for ${named} and 19 more, so`);
  }, 60_000);
});

describe('environments that sent results before and none now', () => {
  const LINE = 'which sent results in the newest history';
  const job = (node: number | string) => `job \` test \` (\` {"node":"${node}"} \`)`;
  const inPull = (comments: FakeComment[]) => ({
    env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge' },
    event: {
      pull_request: { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } },
    },
    repo: { comments },
  });
  /** A run of the matrix on the default branch, with its report job. */
  const onMaster = async (id: number, ...nodes: (number | string)[]) => {
    for (const node of nodes) await collect(String(node), { id });
    return report({ id });
  };

  test('named in the summary and the comment, and not as a warning', async () => {
    await onMaster(1, 22, 24);
    const comments: FakeComment[] = [];
    await collect('24', { ...inPull(comments), id: 2 });
    const { summary, warnings } = await report({ ...inPull(comments), id: 2 });
    const line = `no results in this run from ${job(22)}, ${LINE}`;
    expect(summary).toContain(line);
    expect(comments[0]?.body).toContain(line);
    expect(warnings.join()).not.toContain(LINE);
  });

  test('named under all tests passing, in a comment that is there already', async () => {
    await onMaster(1, 22, 24);
    const comments: FakeComment[] = [];
    await collect('24', { ...inPull(comments), id: 2, inputs: { 'job-context': '77 failure' } });
    await report({ ...inPull(comments), id: 2 });
    writeFileSync('report.xml', suite(PASS));
    await collect('24', { ...inPull(comments), id: 3 });
    await report({ ...inPull(comments), id: 3 });
    expect(comments[0]?.body).toMatch(/all tests passing in the latest run[^\n]*\n\nno results in/);
  });

  test('not named where every one of them sent results', async () => {
    await onMaster(1, 22, 24);
    expect((await onMaster(2, 22, 24)).summary).not.toContain(LINE);
  });

  test('only the newest history counts', async () => {
    await onMaster(1, 22, 24);
    expect((await onMaster(2, 24)).summary).toContain(job(22));
    expect((await onMaster(3, 24)).summary).not.toContain(LINE);
  });

  test('not named where the results of a job could not be read', async () => {
    await onMaster(1, 22, 24);
    await collect('22', { id: 2 });
    for (const artifact of runs.at(-1)?.artifacts ?? []) {
      for (const file of Object.keys(artifact.files)) artifact.files[file] = 'x';
    }
    await collect('24', { id: 2 });
    const { summary } = await report({ id: 2 });
    expect(summary).toContain('could not be read');
    expect(summary).not.toContain(LINE);
  });

  test('not named by a job that does everything itself', async () => {
    await onMaster(1, 22, 24);
    expect((await step({ id: 2 })).summary).not.toContain(LINE);
  });

  test('five of 24 are named, on one line', async () => {
    const nodes = Array.from({ length: 29 }, (_, i) => i + 10);
    await onMaster(1, ...nodes);
    const { summary } = await onMaster(2, ...nodes.slice(24));
    const five = [10, 11, 12, 13, 14].map(job).join(', ');
    expect(summary).toContain(`no results in this run from ${five} and 19 more, ${LINE}`);
    expect(summary.split(LINE)).toHaveLength(2);
  }, 60_000);
});

describe('a comment names its workflow and job', () => {
  const pull = (comments: FakeComment[], env: NodeJS.ProcessEnv = {}) => ({
    env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge', ...env },
    event: {
      pull_request: { number: 7, head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } } },
    },
    repo: { comments },
  });
  const WHO = 'workflow ` ci.yml `, job ` test `';

  test('first, whether tests failed or all of them passed', async () => {
    const comments: FakeComment[] = [];
    await step({ ...pull(comments), inputs: { 'job-context': '77 failure' } });
    expect(comments[0]?.body).toContain(`## flakeverdict\n\n${WHO}  \ncommit `);
    writeFileSync('report.xml', suite(PASS));
    await step({ ...pull(comments), id: 2 });
    expect(comments[0]?.body).toContain(`## flakeverdict\n\n${WHO}\n\nall tests passing`);
  });

  test('as text that can do nothing, and no longer than a name in a comment', async () => {
    const comments: FakeComment[] = [];
    const env = {
      GITHUB_WORKFLOW_REF: 'o/r/.github/workflows/<img>`x.yml@refs/heads/master',
      GITHUB_JOB: 'a '.repeat(300),
    };
    await step(pull(comments, env));
    const line = comments[0]?.body.split('\n').find((l) => l.startsWith('workflow ')) ?? '';
    expect(line).toContain('workflow `` <img>`x.yml ``, job ` a a ');
    expect(line).toContain('…');
    expect(line.length).toBeLessThan(300);
  });
});

describe('html-report', () => {
  const on = { inputs: { 'html-report': 'true' } };
  const reportOf = <T extends { name: string }>(uploads: T[]) =>
    uploads.filter((u) => u.name.endsWith('.html'));

  test('off, which is the default, changes no request and no upload', async () => {
    const plain = await step();
    runs = [];
    const off = await step({ inputs: { 'html-report': 'false' } });
    expect(off.asked).toEqual(plain.asked);
    expect(names(off.uploads)).toEqual(names(plain.uploads));
    expect(off.summary).toBe(plain.summary);
  });

  test('uploads one page as its own artifact, without failure messages, and links it', async () => {
    const { uploads, summary, code } = await step(on);
    const [page] = reportOf(uploads);
    expect(code).toBe(0);
    expect(uploads).toHaveLength(2);
    expect(page?.name).toMatch(/^flakeverdict-report-1-[0-9a-f]{8}\.html$/);
    expect(Object.keys(page?.files ?? {})).toEqual([page?.name]);
    expect(page?.files[page.name]).toContain('checkout');
    expect(page?.files[page.name]).not.toContain('boom');
    expect(page?.retentionDays).toBe(14);
    expect(parseName(page?.name as string)).toBeNull();
    expect(summary).toContain('[HTML report](https://github.com/o/r/actions/runs/1/artifacts/2)');
  });

  test('a refused upload is a warning; the history is saved and the exit code the same', async () => {
    const { code, outputs, said, summary, uploads } = await step({
      ...on,
      refuse: (name) => name.endsWith('.html'),
    });
    expect([code, outputs.history]).toEqual([0, 'saved']);
    expect(said).toContain('the HTML report was not uploaded: refused');
    expect(summary).not.toContain('[HTML report]');
    expect(uploads).toHaveLength(1);
  });

  test('the next run reads its history and nothing from a report', async () => {
    await step(on);
    const [history, page] = runs[0]?.artifacts ?? [];
    const second = await step({ id: 2 });
    expect(page?.name).toMatch(/\.html$/);
    expect(history?.name).toContain('history');
    expect(second.summary).toMatch(/history: 1 run/);
    expect(second.asked.filter((path) => path.endsWith('/zip'))).toHaveLength(1);
  });

  test('a report job writes one page for all environments', async () => {
    await collect('22');
    await collect('24');
    const { uploads } = await report(on);
    const pages = reportOf(uploads);
    expect(pages).toHaveLength(1);
    const html = pages[0]?.files[pages[0].name] ?? '';
    expect(html).toContain('\\"node\\":\\"22\\"');
    expect(html).toContain('\\"node\\":\\"24\\"');
  });
});

test('the page ends with the size of the history, and begins with what is about this run', async () => {
  await collect('22');
  await collect('24');
  const { uploads } = await report({ inputs: { 'html-report': 'true' } });
  const page = uploads.find((u) => u.name.endsWith('.html'));
  const data = JSON.parse(
    /id="data">(.*)<\/script>/.exec(page?.files[page.name] ?? '')?.[1] ?? '',
  ) as { notes: string[]; closing: string[] };
  expect(data.notes.join()).toContain('results from 2 test jobs');
  expect(data.notes.join()).not.toContain('history:');
  expect(data.closing).toEqual([expect.stringMatching(/^history: .* of 15 MB/)]);
});
