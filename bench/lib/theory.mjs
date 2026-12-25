// What independent random failures predict, against what was measured (design note, section 11).
// usage: node bench/lib/theory.mjs <results folder of a group> <rerun folder> <folder for tables>
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRaw } from './metrics.mjs';
import { LATE_SHARE, OUTAGE_COMMITS } from './table.mjs';

const RATES = [
  ['random-1', 0.01],
  ['random-5', 0.05],
  ['random-20', 0.2],
  ['timing', LATE_SHARE],
  ['order', 1 / 3],
];
const POINTS = [10, 20, 50, 100, 200];
const NEEDED = 149;

export const runsFor = (p, confidence) =>
  Math.ceil(Math.log(1 - confidence) / Math.log(1 - p) - 1e-9);

/** The chance of at least one failure in `runs`. */
export const failedBy = (p, runs) => 1 - (1 - p) ** runs;

/** The chance that some commit that ran twice has had a pass and a failure. */
export function flakyBy(p, shape, runs) {
  const pairs = Math.floor(runs / (shape === 'b' ? 5 : 2));
  let none = 1;
  for (let k = 1; k <= pairs; k++) {
    // In an outage a failed push run is left out, so only the other way round counts.
    const commit = shape === 'b' ? 4 * k : k;
    none *= 1 - (OUTAGE_COMMITS.includes(commit) ? 1 : 2) * p * (1 - p);
  }
  return 1 - none;
}

/**
 * The chance that a test of one run per commit has three failure streaks after `runs`, stepping
 * through the runs. With `precedence`, `broken` and `stable` come first (design 4.4).
 */
export function suspectAfter(p, runs, { outages = [], precedence = false } = {}) {
  const step = ([streaks, fails, passes], failed) =>
    failed
      ? [Math.min(3, streaks + (fails === 0 ? 1 : 0)), Math.min(3, fails + 1), 0, 0]
      : [streaks, 0, Math.min(NEEDED, passes + 1), 0];
  let states = new Map([['0,0,0,0', 1]]);
  for (let run = 1; run <= runs; run++) {
    const next = new Map();
    for (const [key, chance] of states) {
      const state = key.split(',').map(Number);
      for (const failed of [true, false]) {
        let after;
        if (state[3]) {
          // A failure in an outage waits for the next run: it counts if that one fails too.
          after = step(failed ? step(state, true) : state, failed);
        } else if (failed && outages.includes(run)) {
          after = [state[0], state[1], state[2], 1];
        } else {
          after = step(state, failed);
        }
        const found = after.join();
        next.set(found, (next.get(found) ?? 0) + chance * (failed ? p : 1 - p));
      }
    }
    states = next;
  }
  let sum = 0;
  for (const [key, chance] of states) {
    const [streaks, fails, passes] = key.split(',').map(Number);
    if (streaks >= 3 && (!precedence || (fails < 3 && passes < NEEDED))) sum += chance;
  }
  return sum;
}

/** The counts that hold the middle 99% of a binomial count of `n` with chance `p`. */
export function centralRange(n, p, level = 0.99) {
  if (p > 0.5) {
    const [low, high] = centralRange(n, 1 - p, level);
    return [n - high, n - low];
  }
  const tail = (1 - level) / 2;
  let chance = (1 - p) ** n;
  let below = chance;
  let k = 0;
  const reach = (share) => {
    while (below < share && k < n) {
      chance *= ((n - k) / (k + 1)) * (p / (1 - p));
      k++;
      below += chance;
    }
    return k;
  };
  return [reach(tail), reach(1 - tail)];
}

/** The chance that `rerun` has seen both a pass and a failure. */
export const decidedBy = (p, runs) => 1 - (1 - p) ** runs - p ** runs;

const percent = (share) => `${(100 * share).toFixed(1)}%`;

function read(results, reruns) {
  const csv = (name) => parseRaw(readFileSync(join(results, name), 'utf8'));
  const calls = reruns
    ? readdirSync(reruns)
        .filter((name) => /^seed-\d+\.json$/.test(name))
        .map((name) => JSON.parse(readFileSync(join(reruns, name), 'utf8')))
    : [];
  return { raw: csv('raw.csv'), first: csv('detection.csv'), calls };
}

/** Each comparison: what was counted, of how many, and the share that was expected. */
export function comparisons({ raw, first, calls }, labels) {
  const found = [];
  const add = (part, what, matching, expected, others = []) => {
    const units = matching.length;
    if (units === 0) return;
    const observed = matching.filter(Boolean).length;
    const [low, high] = centralRange(units, expected);
    const gap = observed < low || observed > high;
    found.push({ part, what, units, observed, expected, low, high, gap, others });
  };
  const of = (rows, category, shape) =>
    rows.filter((r) => labels[r.test] === category && (!shape || r.shape === shape));
  const by = (value, runs) => value !== '' && Number(value) <= runs;

  for (const [category, p] of RATES) {
    for (const confidence of [0.5, 0.8, 0.95]) {
      const runs = Math.min(200, runsFor(p, confidence));
      const what = `${category}: failed by run ${runs} (c = ${confidence})`;
      const failed = of(first, category, 'a').map((r) => by(r.first_failed, runs));
      add('first failure', what, failed, failedBy(p, runs));
    }
  }
  for (const shape of ['b', 'c']) {
    for (const [category, p] of RATES) {
      for (const runs of POINTS) {
        const flaky = of(first, category, shape).map((r) => by(r.first_flaky, runs));
        add('first flaky', `${category}: (${shape}) by ${runs}`, flaky, flakyBy(p, shape, runs));
      }
    }
  }
  for (const [category, p] of RATES) {
    for (const runs of POINTS) {
      const suspect = of(raw, category, 'a')
        .filter((r) => Number(r.runs) === runs)
        .map((r) => r.status === 'suspect');
      const outages = OUTAGE_COMMITS;
      const expected = suspectAfter(p, runs, { outages, precedence: true });
      const others = [suspectAfter(p, runs), suspectAfter(p, runs, { outages })];
      add('suspect', `${category}: (a) at ${runs}`, suspect, expected, others);
    }
  }
  for (const [category, p] of RATES.filter(([c]) => c === 'random-5' || c === 'random-20')) {
    for (const runs of [10, 20, 50, 100]) {
      const decided = rerunTests(calls, labels, category).map(
        (t) => t.state !== 'undecided' && t.passes + t.failures <= runs,
      );
      add('rerun', `${category}: decided by run ${runs}`, decided, decidedBy(p, runs));
    }
  }
  return found;
}

const rerunTests = (calls, labels, category) =>
  calls.flatMap((call) =>
    call.tests.filter((t) => labels[t.id[2].replace(/^test_/, '')] === category),
  );

/** Runs until `rerun` decided, beside what a fixed budget of 149 would take. */
export function rerunSummary(calls, labels) {
  return [
    ['random-5', 0.05],
    ['random-20', 0.2],
  ].map(([category, p]) => {
    const tests = rerunTests(calls, labels, category);
    const runs = tests.map((t) => t.passes + t.failures).sort((a, b) => a - b);
    const states = {};
    for (const { state } of tests) states[state] = (states[state] ?? 0) + 1;
    let mean = 1;
    for (let n = 1; n < NEEDED; n++) mean += 1 - decidedBy(p, n);
    let median = 1;
    while (decidedBy(p, median) < 0.5) median++;
    return {
      category,
      tests: tests.length,
      median:
        (runs[Math.floor((runs.length - 1) / 2)] + runs[Math.ceil((runs.length - 1) / 2)]) / 2,
      mean: runs.reduce((sum, n) => sum + n, 0) / runs.length,
      most: runs.at(-1),
      expectedMedian: median,
      expectedMean: mean,
      states,
    };
  });
}

function written(found, calls, labels) {
  const gaps = found.filter((c) => c.gap).length;
  const lines = [
    '# Theory against measurement',
    '',
    `${found.length} comparisons, ${gaps} outside the central 99% of their binomial distribution. By chance alone about ${(found.length / 100).toFixed(1)} would be, at most. Points on one curve use the same tests, and all tests share the same runs, so the comparisons are not independent.`,
    '',
  ];
  for (const [part, rows] of Map.groupBy(found, (c) => c.part)) {
    const head = ['What', 'Observed', 'Units', 'Expected', '99% range', 'Gap'];
    if (part === 'suspect') head.push('Design 4.5 alone', 'With outages');
    lines.push(`## ${part}`, '', `| ${head.join(' | ')} |`, `|${'---|'.repeat(head.length)}`);
    for (const c of rows) {
      const cells = [c.what, c.observed, c.units, percent(c.expected), `${c.low} to ${c.high}`];
      cells.push(c.gap ? 'GAP' : '', ...c.others.map(percent));
      lines.push(`| ${cells.join(' | ')} |`);
    }
    lines.push('');
  }
  if (calls.length === 0) lines.push('## rerun', '', 'NOT RUN', '');
  else {
    lines.push('## Runs until `rerun` decided, against a fixed budget of 149', '');
    lines.push(
      '| Category | Tests | Median | Mean | Most | Expected median | Expected mean | States |',
      `|${'---|'.repeat(8)}`,
    );
    for (const s of rerunSummary(calls, labels)) {
      const states = Object.entries(s.states).map(([state, n]) => `${n} ${state}`);
      lines.push(
        `| ${s.category} | ${s.tests} | ${s.median} | ${s.mean.toFixed(1)} | ${s.most} | ${s.expectedMedian} | ${s.expectedMean.toFixed(1)} | ${states.join(', ')} |`,
      );
    }
    lines.push('', `Calls: ${calls.map((c) => `${c.runs} runs, stopped ${c.stopped}`).join('; ')}`);
  }
  return `${lines.join('\n')}\n`;
}

if (import.meta.main) {
  const [results, reruns, out] = process.argv.slice(2);
  if (!out) throw new Error('usage: node bench/lib/theory.mjs <results> <rerun folder|-> <tables>');
  const labels = JSON.parse(readFileSync(new URL('../labels.json', import.meta.url), 'utf8'));
  const data = read(results, reruns === '-' ? null : reruns);
  const found = comparisons(data, labels);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'theory.md'), written(found, data.calls, labels));
  const header = 'part,what,observed,units,expected,low,high,gap';
  const rows = found.map((c) =>
    [c.part, c.what, c.observed, c.units, c.expected.toFixed(4), c.low, c.high, Number(c.gap)].join(
      ',',
    ),
  );
  writeFileSync(join(out, 'theory.csv'), `${[header, ...rows].join('\n')}\n`);
  console.log(`${found.length} comparisons, ${found.filter((c) => c.gap).length} gaps`);
}
