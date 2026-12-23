// `flakeverdict doctor`, through the built bundle (ticket 28).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { cli, folder, REPORTS, write } from './testing.js';

const xml = (...names: string[]): string =>
  `<testsuites><testsuite name="s">${names.map((n) => `<testcase classname="c" name="${n}"/>`).join('')}</testsuite></testsuites>`;

const snapshot = (cwd: string) =>
  readdirSync(cwd, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => [path, readFileSync(path, 'utf8')]);

/** A folder whose history holds these runs, one list of test names for each. */
function history(runs: string[][], env: Record<string, string> = {}) {
  const cwd = folder();
  runs.forEach((names, at) => {
    write(cwd, { 'r.xml': xml(...names) });
    const sha = String(at + 1).padStart(7, '0');
    cli(['analyze', 'r.xml', '--history', 'h.jsonl', '--sha', sha], { cwd, env });
  });
  return cwd;
}

test('says the Node version, what each pattern matched and the dialect of each file', () => {
  const cwd = folder();
  write(cwd, { 'r.xml': xml('a', 'b') });
  const { code, stdout } = cli(['doctor', `${REPORTS}/vitest/*.xml`, 'r.xml', 'none/*.xml'], {
    cwd,
  });
  expect(stdout).toContain(`Node ${process.version}`);
  expect(stdout).toMatch(/r\.xml: generic \(no sign of a known runner\), 2 tests/);
  expect(stdout).toContain('vitest (signs of vitest)');
  expect(stdout).toContain('none/*.xml matches no file');
  expect(code).toBe(3);
});

test('says why a file can not be read', () => {
  const cwd = folder();
  write(cwd, { 'r.xml': '<testsuites><testsuite' });
  const { code, stdout } = cli(['doctor', 'r.xml'], { cwd });
  expect(code).toBe(3);
  expect(stdout).toContain('r.xml: rejected:');
});

test('says that hidden retries can not be seen', () => {
  const { code, stdout } = cli(['doctor']);
  expect(code).toBe(0);
  expect(stdout).toContain(
    "retries hidden by Vitest, Jest or pytest can't be detected from a report",
  );
});

test('points to job re-runs when a pytest report shows rerun repeats', () => {
  const { stdout } = cli(['doctor', `${REPORTS}/pytest/retry.xml`]);
  expect(stdout).toContain('pytest-rerunfailures');
  expect(stdout).toContain('job re-runs or `flakeverdict rerun`');
  expect(cli(['doctor', `${REPORTS}/pytest/main.xml`]).stdout).not.toContain(
    'pytest-rerunfailures',
  );
});

test('finds a name that is new on every run, and suggests a pattern', () => {
  const once = Array.from({ length: 6 }, (_, i) => [`order ${1734870000 + i} is saved`, 'a']);
  const cwd = history(once);
  const { stdout } = cli(['doctor', '--history', 'h.jsonl'], { cwd });
  expect(stdout).toContain('unstable name');
  expect(stdout).toContain('order <n> is saved');
  expect(stdout).toContain('"pattern":');
  // A few sample names, not one (design 1.6).
  expect(stdout.split('\n').filter((line) => /order 17\d{8} is saved/.test(line))).toHaveLength(1);
  expect(stdout.match(/order 17\d{8} is saved/g)).toHaveLength(3);
});

test('finds many names that appear in one run each', () => {
  const runs = Array.from({ length: 3 }, (_, run) =>
    Array.from({ length: 12 }, (_, i) => `user ${run * 100 + i} logs in`),
  );
  const { stdout } = cli(['doctor', '--history', 'h.jsonl'], { cwd: history(runs) });
  expect(stdout).toContain('user <n> logs in');
});

test('names a slow pattern, and ends', () => {
  const cwd = folder();
  const normalize = [
    { pattern: '(a+)+$', replace: 'a' },
    { pattern: '\\d+ms', replace: '<n>ms' },
  ];
  write(cwd, {
    'r.xml': xml('a'),
    '.flakeverdict/config.json': JSON.stringify({ identity: { normalize } }),
  });
  const { code, stdout } = cli(['doctor', 'r.xml'], { cwd });
  expect(code).toBe(0);
  expect(stdout).toMatch(/identity\.normalize\[0\].*slow/);
  expect(stdout).not.toMatch(/identity\.normalize\[1\].*slow/);
});

test('says when the reports are read without the name rules', () => {
  const cwd = folder();
  write(cwd, {
    'r.xml': xml('a'),
    '.flakeverdict/config.json': JSON.stringify({
      identity: { normalize: [{ pattern: '(a+)+$', replace: 'a' }] },
    }),
  });
  const { stdout } = cli(['doctor', 'r.xml'], { cwd });
  expect(stdout).toContain('the reports are read without identity.normalize');
});

test('says how many runs the history lacks for stable', () => {
  const { stdout } = cli(['doctor', '--history', 'h.jsonl'], { cwd: history([['a'], ['a']]) });
  expect(stdout).toContain('2 of the 149 runs');
});

test('on GitHub, says when a job seems to have been renamed', () => {
  const env = { GITHUB_ACTIONS: 'true', GITHUB_WORKFLOW: 'ci', GITHUB_JOB: 'test' };
  const cwd = history([['a']]);
  const line = readFileSync(join(cwd, 'h.jsonl'), 'utf8');
  write(cwd, {
    'h.jsonl': line.replaceAll('"workflow":null,"job":null', '"workflow":"ci","job":"test"'),
  });
  expect(cli(['doctor', '--history', 'h.jsonl'], { cwd, env }).stdout).not.toContain('renamed');
  const renamed = { ...env, GITHUB_JOB: 'unit-tests' };
  const { stdout } = cli(['doctor', '--history', 'h.jsonl'], { cwd, env: renamed });
  expect(stdout).toContain("no history for job 'unit-tests'");
  expect(stdout).toContain("'test'");
});

test.each([
  ['a damaged history', 'h.jsonl', '{', 'h.jsonl'],
  ['a damaged config', '.flakeverdict/config.json', '{', '.flakeverdict/config.json'],
])('%s is an input error', (_, path, content, said) => {
  const cwd = folder();
  write(cwd, { [path]: content });
  const args = path === 'h.jsonl' ? ['doctor', '--history', path] : ['doctor'];
  const { code, stdout } = cli(args, { cwd });
  expect(code).toBe(3);
  expect(stdout).toContain(said);
});

test('changes nothing', () => {
  const cwd = history([['a'], ['b']]);
  write(cwd, { '.flakeverdict/config.json': '{"history":{"generation":2}}' });
  const before = snapshot(cwd);
  cli(['doctor', 'r.xml', '--history', 'h.jsonl'], { cwd });
  expect(snapshot(cwd)).toEqual(before);
});

test('keeps outside text harmless', () => {
  const cwd = folder();
  write(cwd, { 'r.xml': xml('a') });
  const { stdout } = cli(['doctor', 'r.xml', '\n::error::x', '--format', 'md'], { cwd });
  expect(stdout).not.toMatch(/^::error::/m);
});
