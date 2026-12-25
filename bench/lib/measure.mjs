// What the detector says after every run of one history, and the simple rules beside it. Nothing
// here knows what a test is.
import { analyze } from '../../packages/core/dist/analyze/analyze.js';
import { readSettings } from '../../packages/core/dist/analyze/settings.js';
import { statuses } from '../../packages/core/dist/analyze/status.js';

/** `failed` is one test's results, oldest first. */
export function simpleRules(failed) {
  const failures = failed.filter(Boolean).length;
  const mixed = failures > 0 && failures < failed.length;
  const changes = failed.filter((f, i) => i > 0 && f !== failed[i - 1]).length;
  // The plan's third condition, a Wilson interval without 0 and 1, holds for every mixed test.
  const flip = mixed && failed.length >= 10 && changes / (failed.length - 1) >= 0.2;
  return { any: Number(failures > 0), mixed: Number(mixed), flip: Number(flip) };
}

/** `test_t001` of pytest is `t001`. */
const nameOf = (id) => JSON.parse(id)[2].replace(/^test_/, '');

/** For each test, whether each record had a failure of it. */
function failuresByTest(history) {
  const found = new Map();
  history.records.forEach((record, at) => {
    const list = history.lists.get(record.tests.testList);
    const failing = new Set(
      record.tests.rows.filter((r) => r.kind === 'attempts').map((r) => r.test),
    );
    list.forEach((id, position) => {
      if (!found.has(id)) found.set(id, []);
      found.get(id)[at] = failing.has(position);
    });
  });
  return found;
}

/** Stops the benchmark if its statuses are not the ones that `analyze` counts. */
function compare(part, tests, settings) {
  const counted = {};
  for (const { status } of tests) counted[status] = (counted[status] ?? 0) + 1;
  for (const [status, count] of Object.entries(analyze(part, { settings }).counts.byStatus)) {
    if ((counted[status] ?? 0) !== count) {
      throw new Error(`analyze counts ${count} tests as ${status}, statuses ${counted[status]}`);
    }
  }
}

/**
 * `rows`: each test at each of `points`. `first`: for each test the run, counted from 1, in which
 * it first failed and was first called `flaky`, `suspect` and `broken`; empty for never.
 */
export function measure(history, points, settings = readSettings()) {
  const failed = failuresByTest(history);
  const first = new Map(
    [...failed].map(([id, results]) => {
      const at = results.indexOf(true);
      return [id, { failed: at < 0 ? '' : at + 1, flaky: '', suspect: '', broken: '' }];
    }),
  );
  const rows = [];
  for (let runs = 1; runs <= history.records.length; runs++) {
    const part = { ...history, records: history.records.slice(0, runs) };
    const { tests } = statuses(part, { settings });
    for (const { id, status } of tests) {
      if (status !== 'stable' && status !== 'insufficient data') first.get(id)[status] ||= runs;
    }
    if (!points.includes(runs)) continue;
    compare(part, tests, settings);
    for (const { id, status } of tests) {
      rows.push({ runs, test: nameOf(id), status, ...simpleRules(failed.get(id).slice(0, runs)) });
    }
  }
  return { rows, first: [...first].map(([id, found]) => ({ test: nameOf(id), ...found })) };
}
