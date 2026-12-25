import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, test, vi } from 'vitest';
import { folderOf, obtain, RUNNERS } from './store.mjs';

const results = mkdtempSync(join(tmpdir(), 'fv-store-'));
afterAll(() => rmSync(results, { recursive: true, force: true }));

test('an execution that is there is checked again before it is used', async () => {
  const execution = { seed: 1, commit: 1, draw: 1 };
  const folder = folderOf(results, execution);
  mkdirSync(folder, { recursive: true });
  for (const runner of RUNNERS) writeFileSync(join(folder, `${runner}.xml`), '<testcase/>');
  const expected = { vitest: 1, pytest: 1, nextest: 1 };
  const run = vi.fn();
  const check = () => {
    throw new Error('not what the seed says');
  };
  await expect(obtain(execution, { results, expected, run, check })).rejects.toThrow(
    'not what the seed says',
  );
  expect(run).not.toHaveBeenCalled();
});
