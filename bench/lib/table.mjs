// The tests of the benchmark: the one place that says how each of them behaves. The generator,
// the outcome check and the labels read it. The records and the detector do not.

export const OUTAGE_COMMITS = [20, 48, 76, 89];
/** `fixed` tests fail before this commit. */
export const FIXED_AT = 30;
/** `regression` tests fail in these commits, both included. */
export const REGRESSION = [60, 69];
/** How often the seeded delay of a timing test is past its deadline. */
export const LATE_SHARE = 0.1;

const RUNNERS = ['vitest', 'pytest', 'nextest'];
// nextest runs each test in its own process, and thread sleeps are timing luck.
const IN_PROCESS = ['vitest', 'pytest'];

const specs = [];
const add = (count, runners, spec) => {
  for (let i = 0; i < count; i++) specs.push({ ...spec, runner: runners[i % runners.length] });
};
add(180, RUNNERS, { kind: 'stable' });
// The setter and the resetter always pass. Only the victim depends on their order.
for (let i = 0; i < 10; i++) {
  for (const kind of ['setter', 'resetter', 'victim']) {
    specs.push({ kind, group: `g${i}`, runner: IN_PROCESS[i % IN_PROCESS.length] });
  }
}
for (const p of [0.01, 0.05, 0.2]) add(30, RUNNERS, { kind: 'random', p });
add(10, IN_PROCESS, { kind: 'timing' });
for (const kind of ['broken', 'fixed', 'regression']) add(10, RUNNERS, { kind });
add(80, RUNNERS, { kind: 'outage' });

const spread = (i) => {
  let h = Math.imul(i + 1, 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
};
// A name says nothing about its test: names are given in a fixed shuffled order.
specs
  .map((_, i) => i)
  .sort((a, b) => spread(a) - spread(b) || a - b)
  .forEach((index, n) => {
    specs[index].name = `t${String(n + 1).padStart(3, '0')}`;
  });

export const TESTS = [...specs].sort((a, b) => (a.name < b.name ? -1 : 1));

/** The category that the metrics count a test in. */
export function labelOf({ kind, p }) {
  if (kind === 'random') return `random-${Math.round(p * 100)}`;
  if (kind === 'victim') return 'order';
  return kind === 'setter' || kind === 'resetter' ? 'stable' : kind;
}
