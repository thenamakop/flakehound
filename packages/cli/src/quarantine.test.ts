// `flakeverdict quarantine`, through the built bundle (ticket 26).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shortId } from '@flakeverdict/core';
import { expect, test } from 'vitest';
import { cli, folder, write } from './testing.js';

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
