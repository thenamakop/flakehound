// Stand-in reports through the project's reader, the records, the history and the measuring step,
// with the expected statuses worked out by hand.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { readSettings } from '../../packages/core/dist/analyze/settings.js';
import { measure } from './measure.mjs';
import { historyOf, readExecution, recordOf } from './records.mjs';
import { shapes } from './schedule.mjs';

const wrong = vi.hoisted(() => ({ on: false }));
vi.mock('../../packages/core/dist/analyze/analyze.js', async (original) => {
  const actual = await original();
  return {
    ...actual,
    analyze: (...given) =>
      wrong.on ? { counts: { byStatus: { flaky: 99 } } } : actual.analyze(...given),
  };
});

// Shape (b) at 20 records: record 9 is the push run of commit 8 and record 10 its nightly run.
const ENTRIES = shapes(20).b;
const FAILS = { a: [], b: [9], c: [2, 6, 11], d: [18, 19, 20] };
const RUNNER_OF = { a: 'vitest', b: 'vitest', c: 'pytest', d: 'nextest' };

const work = mkdtempSync(join(tmpdir(), 'fv-pipeline-'));
afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 5 }));

/** The record of one run. `seconds` is the time that every test is said to take. */
async function record(entry, index, seconds) {
  const folder = join(work, `${seconds}-${index}`);
  mkdirSync(folder, { recursive: true });
  for (const runner of ['vitest', 'pytest', 'nextest']) {
    const cases = Object.keys(FAILS)
      .filter((name) => RUNNER_OF[name] === runner)
      .map((name) => {
        const failed = FAILS[name].includes(index + 1);
        const failure = failed ? '<failure message="check failed">check failed</failure>' : '';
        return `<testcase classname="${runner}" name="${name}" time="${seconds}">${failure}</testcase>`;
      });
    writeFileSync(
      join(folder, `${runner}.xml`),
      `<?xml version="1.0"?><testsuites><testsuite name="${runner}">${cases.join('')}</testsuite></testsuites>`,
    );
  }
  const job = await readExecution(folder, folder);
  return recordOf(job, { ...entry, seed: 1, index }, folder);
}

const recordsTaking = (seconds) =>
  Promise.all(ENTRIES.map((entry, index) => record(entry, index, seconds)));

let history;
beforeAll(async () => {
  history = historyOf(await recordsTaking(1));
});

const statusesAt = (rows, runs) =>
  Object.fromEntries(rows.filter((r) => r.runs === runs).map((r) => [r.test, r.status]));

describe('twenty runs worked out by hand', () => {
  test('the status after 10 and 20 runs, and the run in which each was first called', () => {
    const { rows, first } = measure(history, [10, 20]);
    expect(statusesAt(rows, 10)).toEqual({
      a: 'insufficient data',
      b: 'flaky', // a failure and a pass on commit 8
      c: 'insufficient data', // two failures
      d: 'insufficient data',
    });
    expect(statusesAt(rows, 20)).toEqual({
      a: 'insufficient data',
      b: 'flaky',
      c: 'suspect', // three separate failures
      d: 'broken', // the last three
    });
    const never = { flaky: '', suspect: '', broken: '' };
    expect(first.sort((x, y) => x.test.localeCompare(y.test))).toEqual([
      { test: 'a', failed: '', ...never },
      { test: 'b', failed: 9, ...never, flaky: 10 },
      { test: 'c', failed: 2, ...never, suspect: 11 },
      { test: 'd', failed: 18, ...never, broken: 20 },
    ]);
  });

  test('the given settings are used', () => {
    // At a failure rate of 0.2, 14 passes in a row make a test stable.
    const { rows } = measure(history, [20], readSettings({ failureRate: 0.2 }));
    expect(statusesAt(rows, 20).a).toBe('stable');
  });

  test('the same outcomes with other times give the same records', async () => {
    expect(JSON.stringify(await recordsTaking(2))).toBe(JSON.stringify(await recordsTaking(3)));
  });

  test('statuses that analyze does not count the same stop the benchmark', () => {
    wrong.on = true;
    try {
      expect(() => measure(history, [20])).toThrow('analyze counts 99 tests as flaky');
    } finally {
      wrong.on = false;
    }
  });
});
