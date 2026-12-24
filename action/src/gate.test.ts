// `mode: gate`, from report files to exit code (design 9.6 and 11.2), against a fake GitHub and, for a
// checkout that holds the base commit, a real git repository.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { formatQuarantine, type QuarantineEntry } from '@flakeverdict/core';
import { git, inTerminal } from '@flakeverdict/node';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { codeAfterError, run } from './run.js';
import { fakeGitHub, fakeRunner, HEAD, type Repo } from './testing.js';

/** The clock of the runner in `fakeRunner`, and the start of the job by GitHub's clock. */
const NOW = '2026-12-24T12:00:00Z';
const STARTED = '2026-12-24T11:55:00Z';
const BASE = 'a'.repeat(40);
const QUARANTINE = '.flakeverdict/quarantine.json';
const CONFIG = '.flakeverdict/config.json';

const passing = (name: string) => `<testcase classname="c" name="${name}"/>`;
const failing = (name: string) =>
  `<testcase classname="c" name="${name}"><failure message="boom"/></testcase>`;
const retried = (name: string) =>
  `<testcase classname="c" name="${name}"><flakyFailure message="boom"/></testcase>`;

const entry = (name: string, change: Partial<QuarantineEntry> = {}): QuarantineEntry => ({
  id: ['s', 'c', name],
  file: null,
  reason: 'flaky',
  owner: 'alex',
  addedAt: '2026-01-01',
  expiresAt: '2999-01-01',
  ...change,
});
/** The files of the base commit that quarantine these tests. */
const quarantined = (...names: string[]) => ({
  [QUARANTINE]: formatQuarantine(names.map((name) => entry(name))),
});

let folder: string;
let before: string;

beforeEach(() => {
  before = process.cwd();
  folder = mkdtempSync(join(tmpdir(), 'flakeverdict-'));
  process.chdir(folder);
});

afterEach(() => {
  vi.unstubAllEnvs();
  process.chdir(before);
  rmSync(folder, { recursive: true, force: true });
});

function write(path: string, content: string): void {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), content);
}

/** A report file as the file system dates it: by default written during the job. */
function report(cases: string, { file = 'report.xml', at = '2026-12-24T11:58:00Z' } = {}): void {
  write(file, `<testsuite name="s">${cases}</testsuite>`);
  utimesSync(join(folder, file), new Date(at), new Date(at));
}

/** A commit of these files in a repository here, as `actions/checkout` leaves it. */
function commit(files: Record<string, string>): string {
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], {
      cwd: folder,
    })
      .toString()
      .trim();
  git('init', '--quiet', '--initial-branch=master');
  for (const [path, content] of Object.entries(files)) write(path, content);
  git('add', '--', ...Object.keys(files));
  git('commit', '--quiet', '--message=base');
  return git('rev-parse', 'HEAD');
}

interface Options {
  outcome?: string;
  inputs?: Record<string, string>;
  env?: NodeJS.ProcessEnv;
  /** What the base commit holds, as the API gives it. */
  api?: Record<string, string>;
  /** The base commit, when the checkout holds it. */
  base?: string;
  repo?: Repo;
  io?: (io: ReturnType<typeof fakeRunner>['deps']['io']) => void;
}

async function gate(options: Options = {}) {
  const { outcome = 'failure', base = BASE, api } = options;
  const pull = {
    number: 7,
    head: { sha: 'b'.repeat(40), repo: { full_name: 'o/r' } },
    base: { sha: base },
  };
  write(
    'event.json',
    JSON.stringify({ repository: { default_branch: 'master' }, pull_request: pull }),
  );
  const github = fakeGitHub({
    commits: [base, HEAD],
    files: api ? { [base]: api } : {},
    job: { started_at: STARTED },
    date: NOW,
    ...options.repo,
  });
  const runner = fakeRunner(
    {
      mode: 'gate',
      reports: 'report.xml',
      'test-outcome': outcome,
      'github-token': 'secret-token-0123',
      'job-context': '77 failure',
      ...options.inputs,
    },
    {
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_REF: 'refs/pull/7/merge',
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_EVENT_PATH: join(folder, 'event.json'),
      GITHUB_API_URL: 'https://api.test',
      GITHUB_SHA: HEAD,
      ...options.env,
    },
  );
  runner.deps.fetch = github.fetch;
  options.io?.(runner.deps.io);
  const code = await run(runner.env, runner.deps);
  const said = [...runner.infos, ...runner.warnings, ...runner.errors].join('\n');
  return {
    code,
    result: runner.outputs['gate-result'],
    said,
    infos: runner.infos,
    summary: runner.summary(),
    errors: runner.errors,
    asked: github.requests,
  };
}

const contents = (asked: string[]) => asked.filter((path) => path.startsWith('contents/'));
const jobs = (asked: string[]) => asked.filter((path) => path.startsWith('actions/jobs/'));

// Design 11.2, the first table: the rows that the Action can reach.
describe('how a run ends', () => {
  test('the runner passed: tests passed', async () => {
    report(passing('a'));
    const { code, result, said } = await gate({ outcome: 'success' });
    expect([code, result]).toEqual([0, 'tests-passed']);
    expect(said).toContain('tests passed');
  });

  test('a failure that is not quarantined stays red, with its verdict', async () => {
    report(failing('a') + failing('b'));
    const { code, result, said } = await gate({ api: quarantined('a') });
    expect([code, result]).toEqual([1, 'not-quarantined']);
    expect(said).toContain('s > c > b');
    expect(said).toContain('a reported failure is not quarantined');
  });

  test('the runner failed and the report shows no failure: stays red', async () => {
    report(passing('a'));
    const { code, result, said, asked } = await gate({ api: quarantined('a') });
    expect([code, result]).toEqual([1, 'failed-outside-tests']);
    expect(said).toContain('the runner failed outside the reported tests');
    expect(asked).toEqual([]);
  });

  test('every failure is quarantined: red turns green, and the summary says so', async () => {
    report(failing('a') + passing('b'));
    const { code, result, said, summary } = await gate({ api: quarantined('a') });
    const message =
      'result changed to pass: all 1 reported failures are quarantined. Report files read: 1. Any other failure cause in this step is hidden.';
    expect([code, result]).toEqual([0, 'quarantined']);
    expect(said).toContain(message);
    expect(summary).toContain(message);
    expect(summary).toContain('s > c > a');
  });

  test('an exit code of another problem keeps quarantine out', async () => {
    report(failing('a'));
    const { code, result, said } = await gate({
      api: quarantined('a'),
      inputs: { 'test-exit-code': '2' },
    });
    expect([code, result]).toEqual([1, 'runner-other']);
    expect(said).toContain('a problem other than failed tests');
  });

  test('the exit code for failed tests lets quarantine apply', async () => {
    report(failing('a'));
    const { code } = await gate({ api: quarantined('a'), inputs: { 'test-exit-code': '1' } });
    expect(code).toBe(0);
  });

  test.each(['', 'succes', 'true'])('test-outcome %j is not a result: 2', async (outcome) => {
    report(failing('a'));
    const { code, result, said, asked } = await gate({ outcome, api: quarantined('a') });
    expect([code, result]).toEqual([2, 'outcome-missing']);
    expect(said).toContain("test-outcome is missing, so the test result can't be proven");
    expect(asked).toEqual([]);
  });

  test.each(['cancelled', 'skipped'])('a test step that was %s: 1', async (outcome) => {
    // Judged before the reports are looked for: there are none, and the input is empty.
    const { code, result, said, asked } = await gate({ outcome, inputs: { reports: '' } });
    expect([code, result]).toEqual([1, 'runner-stopped']);
    expect(said).toContain('the test step did not finish');
    expect(asked).toEqual([]);
  });

  test('no reports input, with a result to judge: 2', async () => {
    const { code, said } = await gate({ inputs: { reports: '' } });
    expect([code, said.includes('input reports is missing')]).toEqual([2, true]);
  });

  test.each([
    { outcome: 'success', code: 0 },
    { outcome: 'failure', code: 1 },
  ])('a rejected report, runner $outcome: $code', async ({ outcome, code }) => {
    write('report.xml', '<!DOCTYPE x><testsuite/>');
    const found = await gate({ outcome });
    expect(found.code).toBe(code);
    expect(found.said).toContain('was rejected: ');
    expect(found.said).toContain('Quarantine does not apply');
  });

  test('an old report is rejected, though every failure in it is quarantined', async () => {
    report(failing('a'), { at: '2026-12-24T11:50:00Z' });
    const { code, result, said } = await gate({ api: quarantined('a') });
    expect([code, result]).toEqual([1, 'no-usable-report']);
    expect(said).toContain('report.xml is older than this test run, so it was rejected');
  });

  test.each([
    { outcome: 'success', code: 0 },
    { outcome: 'failure', code: 1 },
  ])('one of the named reports is missing, runner $outcome: $code', async ({ outcome, code }) => {
    report(failing('a'));
    const found = await gate({
      outcome,
      api: quarantined('a'),
      inputs: { reports: 'report.xml\ngone.xml' },
    });
    expect(found.code).toBe(code);
    expect(found.said).toContain('no report matches gone.xml. Quarantine does not apply');
  });

  test.each([
    { outcome: 'success', code: 0 },
    { outcome: 'failure', code: 1 },
  ])('no report at all, runner $outcome: $code', async ({ outcome, code }) => {
    const found = await gate({ outcome, inputs: { reports: 'none-*.xml' } });
    expect([found.code, found.result]).toEqual([code, 'no-usable-report']);
    expect(found.said).toContain('no report matches none-*.xml');
    expect(found.asked).toEqual([]);
  });

  test('the runner passed but the report has a failure', async () => {
    report(failing('a'));
    const { code, said } = await gate({ outcome: 'success' });
    expect(code).toBe(0);
    expect(said).toContain('the runner passed, but the report has 1 failure; is it an old file?');
  });

  test.each([
    { api: quarantined('other'), code: 1, result: 'new-flaky' },
    { api: quarantined('a'), code: 0, result: 'tests-passed' },
  ])(
    'a test that passed on a retry, with fail-on-new-flaky: $result',
    async ({ api, code, result }) => {
      report(retried('a'));
      const found = await gate({
        outcome: 'success',
        api,
        inputs: { 'fail-on-new-flaky': 'true', dialect: 'surefire' },
      });
      expect([found.code, found.result]).toEqual([code, result]);
      expect(found.said.includes('and fail-on-new-flaky is set')).toBe(code === 1);
    },
  );

  test.each([
    { outcome: 'success', code: 0 },
    { outcome: 'failure', code: 1 },
  ])('an error of flakeverdict, runner $outcome: $code', async ({ outcome, code }) => {
    report(passing('a'));
    const found = await gate({
      outcome,
      io: (io) => {
        io.info = () => {
          throw new Error('the log is closed');
        };
      },
    });
    expect([found.code, found.result]).toEqual([code, 'tool-error']);
    expect(found.said).toContain(
      'flakeverdict failed: the log is closed. Quarantine was not applied',
    );
  });

  test.each([
    [{ INPUT_MODE: 'gate', 'INPUT_TEST-OUTCOME': 'success' }, 0],
    [{ INPUT_MODE: 'gate', 'INPUT_TEST-OUTCOME': 'failure' }, 1],
    [{ INPUT_MODE: 'gate', 'INPUT_TEST-OUTCOME': 'cancelled' }, 1],
    [{ INPUT_MODE: 'gate' }, 5],
    [{}, 0],
  ])('an error that nothing caught, with %j: %i', (env, code) => {
    expect(codeAfterError(env)).toBe(code);
  });
});

// Design 11.2, the second table.
describe('what counts as quarantined', () => {
  test.each([
    {
      name: 'an expired entry',
      api: { [QUARANTINE]: formatQuarantine([entry('a', { expiresAt: '2026-01-02' })]) },
      cases: failing('a'),
      says: 'expired on 2026-01-02',
    },
    {
      name: 'a damaged quarantine file',
      api: { [QUARANTINE]: '{' },
      cases: failing('a'),
      says: 'quarantine could not be read, so it was treated as empty',
    },
    {
      name: 'two results with one id',
      api: quarantined('a'),
      cases: failing('a') + failing('a'),
      says: '2 tests share this id',
    },
    {
      name: 'an entry for another file',
      api: { [QUARANTINE]: formatQuarantine([entry('a', { file: 'src/a.test.ts' })]) },
      cases: failing('a'),
      says: 'the entry is for src/a.test.ts',
    },
    {
      name: 'a problem outside any test',
      // With its file named, the other failure is excused, so only the problem keeps the run red.
      api: {
        [QUARANTINE]: formatQuarantine([
          entry('a', { id: ['src/a.test.ts', 'c', 'a'], file: 'src/a.test.ts' }),
        ]),
      },
      cases: `<testcase classname="c" name="a" file="src/a.test.ts"><failure message="boom"/></testcase><testcase classname="Test suite failed to run" name=" Test execution failure: x"><failure message="boom"/></testcase>`,
      says: 'quarantined until 2999-01-01',
      dialect: 'jest',
    },
  ])('$name stays red', async ({ api, cases, says, dialect = '' }) => {
    report(cases);
    const { code, said } = await gate({ api, inputs: { dialect } });
    expect(code).toBe(1);
    expect(said).toContain(says);
  });

  test('an entry that was added in the pull request stays red, and says why', async () => {
    write(QUARANTINE, formatQuarantine([entry('a')]));
    report(failing('a'));
    const { code, said } = await gate({ api: {} });
    expect(code).toBe(1);
    expect(said).toContain('would be quarantined once the entry is on the base branch');
  });
});

describe('where the files of .flakeverdict/ come from', () => {
  test('a checkout that holds the base commit: no request for them', async () => {
    const base = commit(quarantined('a'));
    report(failing('a'));
    const { code, asked } = await gate({ base });
    expect(code).toBe(0);
    expect(asked).toEqual(['actions/jobs/77']);
  });

  test('never from the commit of the change, or the working tree', async () => {
    const base = commit({ [QUARANTINE]: formatQuarantine([]) });
    commit({ [QUARANTINE]: formatQuarantine([entry('a')]) });
    report(failing('a'));
    expect((await gate({ base })).code).toBe(1);
  });

  test('otherwise from the API at the base commit, only when a test failed', async () => {
    report(passing('a'));
    expect((await gate({ outcome: 'success', api: quarantined('a') })).asked).toEqual([]);
    report(failing('a'));
    const config = { [CONFIG]: '{}' };
    const { code, asked } = await gate({ api: { ...quarantined('a'), ...config } });
    expect(code).toBe(0);
    expect(contents(asked)).toEqual([
      `contents/${QUARANTINE}?ref=${BASE}`,
      `contents/${CONFIG}?ref=${BASE}`,
    ]);
    expect(asked.filter((path) => path.startsWith('git/'))).toEqual([]);
  });

  test('a file that is not there is no file, when the commit can be read', async () => {
    report(failing('a'));
    const { code, asked } = await gate({ api: quarantined('a') });
    expect(code).toBe(0);
    expect(asked.filter((path) => path.startsWith('git/'))).toEqual([`git/commits/${BASE}`]);
  });

  const no = (status: number) =>
    new Response('{"message":"Resource not accessible by integration"}', { status });

  test.each([
    { why: 'a 404 for the files and the commit', fail: () => no(404), hint: true },
    { why: 'a 403', fail: () => no(403), hint: true },
    { why: 'a 500', fail: () => no(500), hint: false },
  ])('$why is not an empty quarantine', async ({ fail, hint }) => {
    report(failing('a'));
    const { code, said } = await gate({
      api: quarantined('a'),
      repo: {
        fail: (path) => (path.includes('/contents/') || path.includes('/git/') ? fail() : null),
      },
    });
    expect(code).toBe(1);
    expect(said).toContain('quarantine could not be read, so it was treated as empty');
    expect(said.includes('Is contents: read given?')).toBe(hint);
  });

  test('when one of the two files can not be read, neither is used', async () => {
    report(failing('a'));
    const { code, said } = await gate({
      api: quarantined('a'),
      repo: { fail: (path) => (path.endsWith('config.json') ? no(500) : null) },
    });
    expect(code).toBe(1);
    expect(said).toContain('quarantine could not be read');
  });

  test('on another branch: the newest commit of the default branch, asked for once', async () => {
    report(failing('a'));
    const newest = 'c'.repeat(40);
    write('other.json', JSON.stringify({ repository: { default_branch: 'master' } }));
    const { code, asked } = await gate({
      env: {
        GITHUB_EVENT_NAME: 'push',
        GITHUB_REF: 'refs/heads/feature',
        GITHUB_EVENT_PATH: join(folder, 'other.json'),
      },
      repo: {
        commits: [newest],
        files: { [newest]: quarantined('a') },
        date: NOW,
        job: { started_at: STARTED },
      },
    });
    expect(code).toBe(0);
    expect(asked.filter((path) => path.startsWith('commits/'))).toEqual([
      'commits/refs%2Fheads%2Fmaster',
    ]);
    expect(contents(asked)).toEqual([
      `contents/${QUARANTINE}?ref=${newest}`,
      `contents/${CONFIG}?ref=${newest}`,
    ]);
  });

  const normalize = JSON.stringify({
    identity: { normalize: [{ pattern: '[0-9]+', replace: 'N' }] },
  });

  test.each(['the API', 'the checkout'])(
    'names are matched by the rules of the base commit, read from %s',
    async (from) => {
      const files = { ...quarantined('port N'), [CONFIG]: normalize };
      const where = from === 'the API' ? { api: files } : { base: commit(files) };
      report(failing('port 5123'));
      const { code, result } = await gate(where);
      expect([code, result]).toEqual([0, 'quarantined']);
    },
  );
});

describe('when a report counts as written during the job', () => {
  const failed = async (at: string, repo: Partial<Repo> = {}, inputs = {}) => {
    report(failing('a'), { at });
    return gate({
      api: quarantined('a'),
      inputs,
      repo: {
        files: { [BASE]: quarantined('a') },
        date: NOW,
        job: { started_at: STARTED },
        ...repo,
      },
    });
  };

  test.each([
    // GitHub gives the start in whole seconds, so it may have been up to a second later.
    ['2026-12-24T11:55:00.000Z', 1],
    ['2026-12-24T11:55:01.000Z', 0],
  ])('a file of %s: %i', async (at, code) => {
    expect((await failed(at)).code).toBe(code);
  });

  test.each([
    // GitHub's clock is an hour ahead of the runner's, then an hour behind it.
    { date: '2026-12-24T13:00:00Z', started: '2026-12-24T12:55:00Z' },
    { date: '2026-12-24T11:00:00Z', started: '2026-12-24T10:55:00Z' },
  ])('the two clocks are compared, at $date', async ({ date, started }) => {
    const repo = { date, job: { started_at: started } };
    expect((await failed('2026-12-24T11:58:00Z', repo)).code).toBe(0);
    expect((await failed('2026-12-24T11:50:00Z', repo)).code).toBe(1);
  });

  test.each([
    { why: 'no Date header', repo: { date: undefined }, inputs: {} },
    { why: 'no id of the job', repo: {}, inputs: { 'job-context': '' } },
    { why: 'no start time', repo: { job: undefined }, inputs: {} },
  ])('$why: advice only', async ({ repo, inputs }) => {
    const { code, result, said } = await failed('2026-12-24T11:58:00Z', repo, inputs);
    expect([code, result]).toEqual([1, 'age-unknown']);
    expect(said).toContain('quarantine is shown as advice only');
  });

  test('the start of the job is asked for only when red could turn green', async () => {
    report(failing('a') + failing('b'));
    expect(jobs((await gate({ api: quarantined('a') })).asked)).toEqual([]);
    report(failing('a'));
    expect(jobs((await gate({ outcome: 'success', api: quarantined('a') })).asked)).toEqual([]);
    expect(jobs((await gate({ api: quarantined('a') })).asked)).toEqual(['actions/jobs/77']);
  });
});

// Windows looks for a program in the working folder before PATH, and that folder is the checkout.
test.skipIf(process.platform !== 'win32')('a git.exe in the checkout is not run', async () => {
  // The planted program is a copy of Node. It leaves a mark however it is called.
  const ran = join(folder, 'ran.txt');
  write(
    'mark.cjs',
    `if (/git\\.exe$/i.test(process.execPath)) require('node:fs').writeFileSync(${JSON.stringify(ran)}, 'ran');`,
  );
  copyFileSync(process.execPath, join(folder, 'git.exe'));
  vi.stubEnv('NoDefaultCurrentDirectoryInExePath', undefined);
  vi.stubEnv('NODE_OPTIONS', `--require="${join(folder, 'mark.cjs').replaceAll('\\', '/')}"`);
  // First, that it would run: without this, the test could never fail.
  spawnSync('git', ['-c', 'a.b=c'], { cwd: folder, stdio: 'ignore' });
  expect(existsSync(ran)).toBe(true);
  rmSync(ran);

  report(failing('a'));
  await gate({ api: quarantined('a') });
  expect(existsSync(ran)).toBe(false);
});

test('git is not given the token', () => {
  vi.stubEnv('INPUT_GITHUB-TOKEN', 'secret-token-0123');
  const environment = git(['-c', 'alias.environment=!env', 'environment'], folder);
  expect(environment).toContain('GIT_NO_LAZY_FETCH=1');
  expect(environment).not.toContain('secret-token-0123');
});

test('a long name is never cut inside a word, so that a secret in it is masked whole', () => {
  const secret = 'secret-0123456789';
  expect(inTerminal([{ name: `${'a '.repeat(496)}${secret}` }])).not.toContain('secr');
  expect(inTerminal([{ name: `x${secret.repeat(100)}` }])).toBe('(a name too long to show) …');
});

test('report text reaches the log only between the lines that stop workflow commands', async () => {
  report(failing('::error::x'));
  const { infos } = await gate();
  const [first, , last] = infos.slice(-3);
  const token = /^::stop-commands::(.+)$/.exec(first ?? '')?.[1];
  expect(token).toBeDefined();
  expect(last).toBe(`::${token}::`);
  expect(infos.slice(-2)[0]).toContain('::error::x');
});

describe('what the reviews found', () => {
  test('one old report among fresh ones keeps quarantine out', async () => {
    report(failing('a'));
    report(passing('b'), { file: 'old.xml', at: '2026-12-24T11:50:00Z' });
    const { code, said } = await gate({
      api: quarantined('a'),
      inputs: { reports: 'report.xml\nold.xml' },
    });
    expect(code).toBe(1);
    expect(said).toContain('old.xml is older than this test run');
  });

  test('an old report does not make a passed run fail for a new flaky test', async () => {
    report(retried('a'), { at: '2026-12-24T11:50:00Z' });
    const { code } = await gate({
      outcome: 'success',
      api: quarantined('other'),
      inputs: { 'fail-on-new-flaky': 'true', dialect: 'surefire' },
    });
    expect(code).toBe(0);
  });

  test('a base that could not be read says nothing about merging', async () => {
    write(QUARANTINE, formatQuarantine([entry('a')]));
    report(failing('a'));
    const no = () => new Response('{"message":"no"}', { status: 500 });
    const { code, said } = await gate({
      repo: { fail: (path) => (path.includes('/contents/') ? no() : null) },
    });
    expect(code).toBe(1);
    expect(said).not.toContain('would be quarantined');
  });

  test('on a pull request, a failure is new on this pull request', async () => {
    report(failing('b'));
    expect((await gate({ api: quarantined('a') })).said).toContain('new failure on this PR');
  });

  test('every red end has an annotation', async () => {
    report(retried('a'));
    const { errors } = await gate({
      outcome: 'success',
      api: quarantined('other'),
      inputs: { 'fail-on-new-flaky': 'true', dialect: 'surefire' },
    });
    expect(errors.join()).toContain('flakeverdict gate: fail (new-flaky)');
  });

  test('on another branch, the checked-out commit of the branch is not the one that is read', async () => {
    const newest = commit({ [QUARANTINE]: formatQuarantine([]) });
    commit({ [QUARANTINE]: formatQuarantine([entry('a')]) });
    write('other.json', JSON.stringify({ repository: { default_branch: 'master' } }));
    report(failing('a'));
    const { code } = await gate({
      env: {
        GITHUB_EVENT_NAME: 'push',
        GITHUB_REF: 'refs/heads/feature',
        GITHUB_EVENT_PATH: join(folder, 'other.json'),
      },
      repo: { commits: [newest], date: NOW, job: { started_at: STARTED } },
    });
    expect(code).toBe(1);
  });

  test.each([
    ['100', 0, 'quarantined'],
    ['1', 1, 'runner-other'],
  ])('nextest: exit code %s', async (exit, code, result) => {
    report(failing('a'));
    const found = await gate({
      api: quarantined('a'),
      inputs: { dialect: 'nextest', 'test-exit-code': exit },
    });
    expect([found.code, found.result]).toEqual([code, result]);
  });

  test('a quarantine file over the size limit is not read through the API', async () => {
    report(failing('a'));
    const large = `${quarantined('a')[QUARANTINE]}${' '.repeat(1_100_000)}`;
    const { code, said } = await gate({ api: { [QUARANTINE]: large } });
    expect(code).toBe(1);
    expect(said).toContain('is over 1000000 bytes');
  });
});

describe('a report that counts more failures than it shows', () => {
  const short = () => {
    write(
      'report.xml',
      `<testsuite name="s" tests="3" failures="2">${failing('a')}${passing('b')}</testsuite>`,
    );
    utimesSync(
      join(folder, 'report.xml'),
      new Date('2026-12-24T11:58:00Z'),
      new Date('2026-12-24T11:58:00Z'),
    );
  };

  test('stays red, and names the file and both numbers', async () => {
    short();
    const { code, result, said } = await gate({ api: quarantined('a') });
    expect([code, result]).toEqual([1, 'partial-report']);
    expect(said).toContain('report.xml declares 2 failures and errors in the suite s and shows 1');
  });

  test('changes nothing for a passed run', async () => {
    short();
    const { code, said } = await gate({ outcome: 'success', api: quarantined('a') });
    expect(code).toBe(0);
    expect(said).not.toContain('declares');
  });

  test('a failure that only the top of the report counts stays red too', async () => {
    const inner = `<testsuite name="s">${failing('a')}${passing('b')}</testsuite>`;
    write('report.xml', `<testsuites tests="3" failures="2">${inner}</testsuites>`);
    const written = new Date('2026-12-24T11:58:00Z');
    utimesSync(join(folder, 'report.xml'), written, written);
    const { code, result, said } = await gate({ api: quarantined('a') });
    expect([code, result]).toEqual([1, 'partial-report']);
    expect(said).toContain('report.xml declares 2 failures and errors at its top and shows 1');
  });
});

describe('fail-on-new-flaky when quarantine can not be read', () => {
  const inputs = { 'fail-on-new-flaky': 'true', dialect: 'surefire' };
  const down = (path: string) =>
    path.includes('/contents/') ? new Response('{}', { status: 502 }) : null;

  test('a passed run stays green, with a warning that says why', async () => {
    report(retried('a'));
    const { code, said } = await gate({ outcome: 'success', inputs, repo: { fail: down } });
    expect(code).toBe(0);
    expect(said).toContain('fail-on-new-flaky was not checked');
    expect(said).toContain('quarantine could not be read');
    expect(said).not.toContain('new flaky test');
  });

  test('a failed run stays red for its own reason', async () => {
    report(failing('b') + retried('a'));
    const { code, result } = await gate({ inputs, repo: { fail: down } });
    expect([code, result]).toEqual([1, 'not-quarantined']);
  });

  test('a quarantine that is not there is one that was read', async () => {
    report(retried('a'));
    const { code, result } = await gate({ outcome: 'success', inputs, api: {} });
    expect([code, result]).toEqual([1, 'new-flaky']);
  });
});

test('a summary that can not list every quarantined failure says how many more there are', async () => {
  const names = Array.from({ length: 102 }, (_, i) => `t${i}`);
  report(names.map(failing).join(''));
  const { code, summary } = await gate({ api: quarantined(...names) });
  expect(code).toBe(0);
  expect(summary).toContain('- and 2 more');
});
