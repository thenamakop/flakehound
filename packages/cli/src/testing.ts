// Helpers for the end-to-end tests, which start the built bundle.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export const BUNDLE = at('../dist/flakeverdict.js');
export const FIXTURES = at('../test/e2e-fixtures');
export const REPORTS = at('../../core/test/fixtures').replaceAll('\\', '/');
export const VITEST = at('../../../node_modules/vitest/vitest.mjs');

/** An empty folder, so that no repository, config or history of this one is picked up. */
export const folder = (): string => mkdtempSync(join(tmpdir(), 'flakeverdict-test-'));

/**
 * The environment of a test, with these changes. A value of `undefined` takes the variable away,
 * however it is written: names ignore case on Windows, and a test runner can pass them on in
 * capitals.
 */
export function environment(changes: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = {
    ...process.env,
    // The CI that runs these tests must not change what they see.
    GITHUB_ACTIONS: '',
    GITHUB_EVENT_PATH: '',
    GITHUB_STEP_SUMMARY: '',
    ...changes,
  };
  const gone = Object.entries(changes)
    .filter(([, value]) => value === undefined)
    .map(([name]) => name.toUpperCase());
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !gone.includes(name.toUpperCase())),
  );
}

export function cli(args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  const { cwd = folder(), env = {} } = options;
  const done = spawnSync(process.execPath, [BUNDLE, ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 2 ** 20,
    env: environment(env),
  });
  return { code: done.status, stdout: done.stdout, stderr: done.stderr, cwd };
}

/** git without the settings of the machine that runs the tests. */
export function git(cwd: string, ...args: string[]): string {
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: join(cwd, 'no-such-config'),
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
  return execFileSync('git', [...who, ...args], { cwd, env, encoding: 'utf8' }).trim();
}

export function write(cwd: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  }
}

/** A repository in a new folder, with these files in its one commit. */
export function repository(files: Record<string, string> = {}) {
  const cwd = folder();
  git(cwd, 'init', '--quiet');
  write(cwd, { 'README.md': 'x\n', ...files });
  git(cwd, 'add', '--all');
  git(cwd, 'commit', '--quiet', '--message', 'base');
  return { cwd, commit: git(cwd, 'rev-parse', 'HEAD') };
}
