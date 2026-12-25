// Executions on disk, safe to stop and start: each is written to a new folder and renamed when it
// is complete.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const RUNNERS = ['vitest', 'pytest', 'nextest'];

export const folderOf = (results, { seed, commit, draw }) =>
  join(results, 'runs', `seed-${seed}`, `commit-${commit}-draw-${draw}`);

/** All three reports are there, each with the tests of its suite. */
export function isComplete(folder, expected) {
  return RUNNERS.every((runner) => {
    const file = join(folder, `${runner}.xml`);
    if (!existsSync(file)) return false;
    return readFileSync(file, 'utf8').match(/<testcase\b/g)?.length === expected[runner];
  });
}

/** The folder of this execution: the one that is there, or a new one. Both are checked. */
export async function obtain(execution, { results, expected, run, check, worker }) {
  const folder = folderOf(results, execution);
  if (isComplete(folder, expected)) {
    check(folder, execution);
    return folder;
  }
  mkdirSync(join(results, 'tmp'), { recursive: true });
  const made = mkdtempSync(join(results, 'tmp', 'run-'));
  await run(made, execution, worker);
  check(made, execution);
  // Only ever a folder of this harness that lacks a report.
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(dirname(folder), { recursive: true });
  renameSync(made, folder);
  return folder;
}

/** `work(item, worker)` for every item, `limit` at once. The first failure stops the rest. */
export async function inParallel(items, limit, work) {
  let next = 0;
  let failure = null;
  const one = async (_, worker) => {
    while (!failure && next < items.length) {
      try {
        await work(items[next++], worker);
      } catch (error) {
        failure ??= error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, one));
  if (failure) throw failure;
}
