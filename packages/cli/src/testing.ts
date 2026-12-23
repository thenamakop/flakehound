// Helpers for the end-to-end tests, which start the built bundle.
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export const BUNDLE = at('../dist/flakehound.js');
export const FIXTURES = at('../test/e2e-fixtures');
export const REPORTS = at('../../core/test/fixtures').replaceAll('\\', '/');
export const VITEST = at('../../../node_modules/vitest/vitest.mjs');

/** An empty folder, so that no repository, config or history of this one is picked up. */
export const folder = (): string => mkdtempSync(join(tmpdir(), 'flakehound-test-'));

export function cli(args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  const { cwd = folder(), env = {} } = options;
  const done = spawnSync(process.execPath, [BUNDLE, ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 2 ** 20,
    // The CI that runs these tests must not change what they see.
    env: { ...process.env, GITHUB_ACTIONS: '', ...env },
  });
  return { code: done.status, stdout: done.stdout, stderr: done.stderr, cwd };
}
