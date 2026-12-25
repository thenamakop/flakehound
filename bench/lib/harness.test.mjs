import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, test } from 'vitest';
import { folderOf } from './store.mjs';

const script = (path) => fileURLToPath(new URL(path, import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'fv-harness-'));
afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 5 }));

function harness(out, env = {}) {
  const args = [script('../run.mjs'), '--quick', '--seeds', '1', '--out', out];
  args.push('--exec', script('./stand-in.mjs'), '--concurrency', '4');
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env } });
  let said = '';
  child.stdout.on('data', (chunk) => {
    said += chunk;
  });
  child.stderr.on('data', (chunk) => {
    said += chunk;
  });
  const done = new Promise((resolve) => child.on('close', (code) => resolve({ code, said })));
  return { child, done };
}

async function finished(out) {
  const { code, said } = await harness(out).done;
  expect(code, said).toBe(0);
  return readFileSync(join(out, 'records', 'seed-1.ndjson'), 'utf8');
}

const hanging = (out) =>
  existsSync(join(out, 'tmp')) &&
  readdirSync(join(out, 'tmp')).some((run) => existsSync(join(out, 'tmp', run, 'hanging')));

test('a harness that is killed in an execution ends with the same records after a restart', async () => {
  const whole = join(work, 'whole');
  const stopped = join(work, 'stopped');
  const expected = await finished(whole);

  const first = harness(stopped, { STAND_IN_HANG: '9 1' });
  await expect.poll(() => hanging(stopped), { timeout: 30_000, interval: 50 }).toBe(true);
  first.child.kill('SIGKILL');
  await first.done;
  // The half-written execution is not taken for a result.
  expect(existsSync(folderOf(stopped, { seed: 1, commit: 9, draw: 1 }))).toBe(false);

  expect(await finished(stopped)).toBe(expected);

  // Nor is a folder that has lost one of its reports.
  rmSync(join(folderOf(stopped, { seed: 1, commit: 2, draw: 1 }), 'nextest.xml'));
  expect(await finished(stopped)).toBe(expected);
}, 120_000);
