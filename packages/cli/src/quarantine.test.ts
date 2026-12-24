// `flakeverdict quarantine`, through the built bundle (ticket 26).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shortId } from '@flakeverdict/core';
import { expect, test } from 'vitest';
import { cli, folder, repository, write } from './testing.js';

const FILE = '.flakeverdict/quarantine.json';
const SHORT = shortId(JSON.stringify(['s', 'c', 'a']));
const REPORT = `<testsuites><testsuite name="s">
<testcase classname="c" name="a" file="src/a.test.ts"><failure message="boom"/></testcase>
<testcase classname="c" name="b"/>
</testsuite></testsuites>`;

const project = (): string => {
  const cwd = folder();
  write(cwd, { 'r.xml': REPORT });
  return cwd;
};
const read = (cwd: string): string => readFileSync(join(cwd, FILE), 'utf8');
const ADD = ['--reason', 'times out', '--owner', 'alex', '--expires', '2999-01-01'];
const add = (cwd: string, id = SHORT, rest: string[] = ADD) =>
  cli(['quarantine', 'add', id, 'r.xml', ...rest], { cwd });

test.each(['--reason', '--owner', '--expires'])('add refuses without %s', (flag) => {
  const cwd = project();
  const at = ADD.indexOf(flag);
  const { code, stderr } = add(cwd, SHORT, ADD.toSpliced(at, 2));
  expect(code).toBe(2);
  expect(stderr).toContain(flag);
  expect(existsSync(join(cwd, FILE))).toBe(false);
});

test.each([
  ['a date in the past', '2020-01-01'],
  ['a date that does not exist', '2999-02-30'],
])('add refuses %s', (_, date) => {
  const cwd = project();
  expect(add(cwd, SHORT, [...ADD.slice(0, -1), date]).code).toBe(2);
  expect(existsSync(join(cwd, FILE))).toBe(false);
});

test('add stores the id, the source file, and who, why and until when', () => {
  const cwd = project();
  const { code, stdout } = add(cwd);
  expect(code).toBe(0);
  expect(stdout).toContain('s > c > a');
  expect(stdout).toContain('base branch');
  expect(JSON.parse(read(cwd))).toEqual({
    version: 1,
    entries: [
      {
        id: ['s', 'c', 'a'],
        file: 'src/a.test.ts',
        reason: 'times out',
        owner: 'alex',
        addedAt: new Date().toISOString().slice(0, 10),
        expiresAt: '2999-01-01',
      },
    ],
  });
});

test('adding twice and removing an unknown test leave the file as it was', () => {
  const cwd = project();
  add(cwd);
  const before = read(cwd);
  const twice = add(cwd);
  expect(twice.code).toBe(2);
  expect(twice.stderr).toContain('already');
  const unknown = cli(['quarantine', 'remove', '000000000000'], { cwd });
  expect(unknown.code).toBe(2);
  expect(unknown.stderr).toContain('no entry');
  expect(read(cwd)).toBe(before);
});

test('an unknown id is not added', () => {
  const cwd = project();
  const { code, stderr } = add(cwd, '000000000000');
  expect(code).toBe(2);
  expect(stderr).toContain('no test');
  expect(existsSync(join(cwd, FILE))).toBe(false);
});

test('remove takes the entry out', () => {
  const cwd = project();
  add(cwd);
  expect(cli(['quarantine', 'remove', SHORT], { cwd }).code).toBe(0);
  expect(JSON.parse(read(cwd))).toEqual({ version: 1, entries: [] });
});

// One test id can have an entry for each file that holds it (design 9.6).
test('remove says every entry that it takes out, and list keeps them in one order', () => {
  const cwd = project();
  const entry = { reason: 'r', owner: 'o', addedAt: '2020-01-01', expiresAt: '2999-01-01' };
  const entries = ['b.ts', 'a.ts'].map((file) => ({ id: ['s', 'c', 'a'], file, ...entry }));
  write(cwd, { [FILE]: JSON.stringify({ version: 1, entries }) });
  const listed = JSON.parse(cli(['quarantine', 'list', '--format', 'json'], { cwd }).stdout);
  expect(listed.entries.map((e: { file: string }) => e.file)).toEqual(['a.ts', 'b.ts']);
  const { stdout } = cli(['quarantine', 'remove', SHORT], { cwd });
  expect(stdout).toContain(`(${SHORT}) in a.ts`);
  expect(stdout).toContain(`(${SHORT}) in b.ts`);
});

test('list shows what is quarantined, and what has expired', () => {
  const cwd = project();
  const entry = { reason: 'r', owner: 'o', addedAt: '2020-01-01' };
  write(cwd, {
    [FILE]: JSON.stringify({
      version: 1,
      entries: [
        { id: ['s', 'c', 'old'], ...entry, expiresAt: '2020-02-01' },
        { id: ['s', 'c', 'new\n::error::x'], ...entry, expiresAt: '2999-01-01' },
      ],
    }),
  });
  const { code, stdout } = cli(['quarantine', 'list'], { cwd });
  expect(code).toBe(0);
  expect(stdout).toContain('expired on 2020-02-01');
  expect(stdout).toContain('until 2999-01-01');
  expect(stdout).not.toMatch(/^::error::/m);
  const json = JSON.parse(cli(['quarantine', 'list', '--format', 'json'], { cwd }).stdout);
  expect(json.entries.map((e: { expired: boolean }) => e.expired)).toEqual([false, true]);
});

test('list without a file says that nothing is quarantined', () => {
  const { code, stdout } = cli(['quarantine', 'list']);
  expect(code).toBe(0);
  expect(stdout).toContain('nothing is quarantined');
});

test.each([
  ['add', [SHORT, 'r.xml', ...ADD]],
  ['remove', [SHORT]],
  ['list', []],
])('%s does not touch a damaged file', (action, args) => {
  const cwd = project();
  write(cwd, { [FILE]: '{"version":1,' });
  const { code, stderr } = cli(['quarantine', action, ...args], { cwd });
  expect(code).toBe(3);
  expect(stderr).toContain(FILE);
  expect(read(cwd)).toBe('{"version":1,');
});

test('other commands do not write the file', () => {
  const cwd = project();
  add(cwd);
  const before = read(cwd);
  cli(['analyze', 'r.xml', '--history', 'h.jsonl'], { cwd });
  cli(['gate', 'r.xml', '--runner-exit', '1'], { cwd });
  expect(read(cwd)).toBe(before);
});

const entryOf = (id: string[], file?: string) => ({
  id,
  ...(file ? { file } : {}),
  reason: 'r',
  owner: 'o',
  addedAt: '2026-01-01',
  expiresAt: '2999-01-01',
});
const listOf = (...entries: unknown[]) => JSON.stringify({ version: 1, entries });
const exportAs = (cwd: string, format: string, out: string, rest: string[] = []) =>
  cli(['quarantine', 'export', '--format', format, '--out', out, ...rest], { cwd });

test('export writes the list of one runner, and says what it can not name', () => {
  const cwd = folder();
  write(cwd, {
    [FILE]: listOf(entryOf(['shop', 'shop', 'a']), entryOf(['pytest', 'tests.x', 'b'])),
  });
  const done = exportAs(cwd, 'nextest', 'skip.filter');
  expect(done.code).toBe(0);
  expect(readFileSync(join(cwd, 'skip.filter'), 'utf8')).toBe(
    'not ((binary_id(=shop) & test(=a)))\n',
  );
  expect(done.stdout).toContain('not named, so it still runs: pytest > tests.x > b');
  expect(done.stdout).toContain('quarantine remove <id>');
  expect(done.stderr).toContain('--base');
});

test.each(['vitest', 'jest'])('export for %s names gate and writes nothing', (format) => {
  const cwd = folder();
  write(cwd, { [FILE]: listOf() });
  const done = exportAs(cwd, format, 'skip.txt');
  expect(done.code).toBe(2);
  expect(done.stderr).toContain('gate');
  expect(existsSync(join(cwd, 'skip.txt'))).toBe(false);
});

test.each([
  'skip.txt',
  'my-list.py',
  '1st.py',
  'class.py',
  'a.b.py',
  'site.py',
  '.flakeverdict/x.py',
])('export for pytest refuses --out %s', (out) => {
  const cwd = folder();
  write(cwd, { [FILE]: listOf() });
  expect(exportAs(cwd, 'pytest', out).code).toBe(2);
  expect(existsSync(join(cwd, out))).toBe(false);
});

test('export --base reads the commit, not what a change did to the file', () => {
  const { cwd, commit } = repository({ [FILE]: listOf(entryOf(['shop', 'shop', 'a'])) });
  write(cwd, { [FILE]: listOf(entryOf(['shop', 'shop', 'broken_by_this_change'])) });
  expect(exportAs(cwd, 'nextest', 'skip.filter', ['--base', commit]).code).toBe(0);
  expect(readFileSync(join(cwd, 'skip.filter'), 'utf8')).toContain('test(=a)');
});

test.each([
  ['the checkout does not hold', {}, 'f'.repeat(40)],
  ['holds a damaged list', { [FILE]: '{' }, null],
])('export leaves the old file and says so for a commit that %s', (_, files, other) => {
  const { cwd, commit } = repository(files);
  write(cwd, { 'skip.filter': 'old\n' });
  const done = exportAs(cwd, 'nextest', 'skip.filter', ['--base', other ?? commit]);
  expect(done.code).toBe(3);
  expect(done.stderr).toContain('skip.filter was not updated');
  expect(readFileSync(join(cwd, 'skip.filter'), 'utf8')).toBe('old\n');
});

const python = ['python', 'python3'].find(
  (name) => spawnSync(name, ['-m', 'pytest', '--version']).status === 0,
);

test.skipIf(!python)('pytest leaves out exactly the listed test, and counts it', () => {
  const cwd = folder();
  write(cwd, {
    'test_shop.py':
      'import pytest\n\ndef test_a():\n    pass\n\ndef test_ab():\n    pass\n\n' +
      '@pytest.mark.parametrize("s", ["a  b", "c  d", "c d"])\ndef test_s(s):\n    pass\n',
    [FILE]: listOf(
      // As a history has them: runs of spaces are one space.
      entryOf(['pytest', 'test_shop', 'test_s[a b]'], 'test_shop.py'),
      entryOf(['pytest', 'test_shop', 'test_s[c d]'], 'test_shop.py'),
      entryOf(['pytest', 'test_shop', 'test_a'], 'test_shop.py'),
      entryOf(['pytest', 'test_shop', 'test_"q" \\ \n)]+1'], 'test_shop.py'),
    ),
  });
  expect(exportAs(cwd, 'pytest', 'quarantine_deselect.py').code).toBe(0);
  const run = spawnSync(
    python as string,
    ['-m', 'pytest', '-p', 'quarantine_deselect', '-v', '-p', 'no:cacheprovider'],
    { cwd, encoding: 'utf8' },
  );
  expect(run.status, run.stdout + run.stderr).toBe(0);
  expect(run.stdout).toContain('test_shop.py::test_ab PASSED');
  expect(run.stdout).not.toContain('test_shop.py::test_a PASSED');
  expect(run.stdout).not.toContain('test_shop.py::test_s[a  b]');
  // Both `c d` share one id, so neither is left out.
  expect(run.stdout).toContain('test_shop.py::test_s[c  d] PASSED');
  expect(run.stdout).toContain('test_shop.py::test_s[c d] PASSED');
  expect(run.stdout).toContain('3 passed, 2 deselected');
});

test('export says the file was not updated when --base is no commit id', () => {
  const cwd = folder();
  write(cwd, { 'skip.filter': 'old\n' });
  const done = exportAs(cwd, 'nextest', 'skip.filter', ['--base', 'main']);
  expect(done.code).toBe(2);
  expect(done.stderr).toContain('skip.filter was not updated');
});

test('the command to run nextest holds a file name with a space together', () => {
  const cwd = folder();
  const done = exportAs(cwd, 'nextest', 'my list.filter');
  expect(done.stdout).toContain(`run: cargo nextest run -E "$(cat 'my list.filter')"`);
});

test('the command to run nextest keeps the backslashes of a path', () => {
  const cwd = folder();
  write(cwd, { 'sub/keep': '' });
  const done = exportAs(cwd, 'nextest', 'sub\\skip.filter');
  expect(done.stdout).toContain(`run: cargo nextest run -E "$(cat 'sub\\skip.filter')"`);
});
