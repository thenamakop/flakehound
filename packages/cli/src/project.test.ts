// A repository that was copied or crafted must not get git to run a program for it.
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { cli, folder, git, repository, write } from './testing.js';

const REPORT =
  '<testsuites><testsuite name="s"><testcase classname="c" name="a"/></testsuite></testsuites>';
const FILES = { '.gitattributes': '*.txt filter=x\n', 'a.txt': '1\n', 'r.xml': REPORT };

/** A shell command that leaves a mark in `file`. */
const mark = (file: string): string => `echo ran >> "${file.replaceAll('\\', '/')}"`;

let day = 1;
/** Makes git look into the file again. */
function touch(path: string): void {
  const when = new Date(2001, 0, day++);
  utimesSync(path, when, when);
}

/** Plain git runs the program: without that, a test here could never fail. */
function control(cwd: string, ran: string, file: string): void {
  touch(file);
  try {
    git(cwd, 'status');
  } catch {
    // A filter that does not speak git's protocol fails the command, after it has run.
  }
  expect(existsSync(ran)).toBe(true);
  rmSync(ran);
  touch(file);
}

function analyze(cwd: string, env: NodeJS.ProcessEnv = {}): void {
  expect(cli(['analyze', 'r.xml'], { cwd, env }).code).toBe(0);
}

describe('git does not run what the repository names', () => {
  test.each([
    ['a filter', (cwd: string, run: string) => git(cwd, 'config', 'filter.x.clean', `${run}; cat`)],
    [
      'a filter that stays running',
      (cwd: string, run: string) => git(cwd, 'config', 'filter.x.process', run),
    ],
    [
      'a hook',
      (cwd: string, run: string) =>
        writeFileSync(join(cwd, '.git/hooks/post-index-change'), `#!/bin/sh\n${run}\n`, {
          mode: 0o755,
        }),
    ],
    ['core.fsmonitor', (cwd: string, run: string) => git(cwd, 'config', 'core.fsmonitor', run)],
  ])('%s', (_, plant) => {
    const { cwd } = repository(FILES);
    const ran = join(cwd, 'ran.txt');
    plant(cwd, mark(ran));
    control(cwd, ran, join(cwd, 'a.txt'));
    analyze(cwd);
    expect(existsSync(ran)).toBe(false);
  });

  test('a filter of a repository inside it', () => {
    const { cwd } = repository({ 'r.xml': REPORT });
    const inner = join(cwd, 'sub');
    mkdirSync(inner);
    git(inner, 'init', '--quiet');
    write(inner, { '.gitattributes': '*.txt filter=y\n', 'a.txt': '1\n' });
    git(inner, 'add', '--all');
    git(inner, 'commit', '--quiet', '--message', 'inner');
    git(cwd, 'add', 'sub');
    git(cwd, 'commit', '--quiet', '--message', 'sub');
    const ran = join(cwd, 'ran.txt');
    git(inner, 'config', 'filter.y.clean', `${mark(ran)}; cat`);
    control(cwd, ran, join(inner, 'a.txt'));
    analyze(cwd);
    expect(existsSync(ran)).toBe(false);
  });

  // Ordinary tracked files can make up a repository, so a plain clone carries it.
  test('a filter of a bare repository among the files', () => {
    const cwd = folder();
    git(cwd, 'init', '--quiet', '--bare', 'pkg');
    const pkg = join(cwd, 'pkg');
    write(pkg, FILES);
    git(pkg, '--git-dir=.', '--work-tree=.', 'add', 'a.txt', '.gitattributes');
    const ran = join(cwd, 'ran.txt');
    git(pkg, 'config', 'core.bare', 'false');
    git(pkg, 'config', 'core.worktree', '.');
    git(pkg, 'config', 'filter.x.clean', `${mark(ran)}; cat`);
    control(pkg, ran, join(pkg, 'a.txt'));
    analyze(pkg);
    expect(existsSync(ran)).toBe(false);
  });

  // Git LFS is set up this way, by the user or by the CI's checkout.
  test('but a filter from your own git config still runs', () => {
    const { cwd } = repository(FILES);
    const ran = join(cwd, 'ran.txt');
    const own = join(cwd, 'own.txt');
    write(cwd, {
      'own.config': `[filter "x"]\n\tclean = ${JSON.stringify(`${mark(own)}; cat`)}\n`,
    });
    git(cwd, 'config', 'filter.x.clean', `${mark(ran)}; cat`);
    touch(join(cwd, 'a.txt'));
    analyze(cwd, { GIT_CONFIG_GLOBAL: join(cwd, 'own.config') });
    expect(existsSync(own)).toBe(true);
    expect(existsSync(ran)).toBe(false);
  });
});
