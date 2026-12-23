import { expect, test } from 'vitest';
import { keyOf } from '../ingest/normalize.js';
import { unstableNames } from './families.js';

const id = (name: string) => keyOf({ suite: 's', classname: 'c', name });
/** The names that each run listed. */
const found = (runs: string[][]) =>
  unstableNames(runs.map((names, run) => ({ runId: String(run), ids: names.map(id).sort() })));
const runs = (count: number, names: (run: number) => string[]) =>
  Array.from({ length: count }, (_, run) => names(run));

test('a name with the time in it is flagged after 5 runs, with a pattern', () => {
  const clock = (run: number) => [`order ${1_734_870_000 + run} is saved`, 'adds an item'];
  expect(found(runs(4, clock))).toEqual([]);
  expect(found(runs(5, clock))).toEqual([
    {
      suite: 's',
      classname: 'c',
      family: 'order <n> is saved',
      ids: 5,
      samples: [
        'order 1734870000 is saved',
        'order 1734870001 is saved',
        'order 1734870002 is saved',
      ],
      suggestion: { pattern: 'order \\d+ is saved', replace: 'order <n> is saved' },
    },
  ]);
});

test('many names that each ran once, over 3 runs, are flagged', () => {
  const many = (run: number) => Array.from({ length: 9 }, (_, i) => `user ${run * 9 + i} logs in`);
  expect(found(runs(2, many))).toEqual([]);
  expect(found(runs(3, many))).toMatchObject([{ family: 'user <n> logs in', ids: 27 }]);
});

test('a new test with 25 parameters is not flagged on its first run', () => {
  const parameters = Array.from({ length: 25 }, (_, i) => `adds[${i}]`);
  expect(found([['other'], ['other'], ['other', ...parameters]])).toEqual([]);
  expect(found(runs(10, () => parameters))).toEqual([]);
});

test('names that differ in ordinary words are not detected', () => {
  const people = ['Asha', 'Ben', 'Chen', 'Dana', 'Eli', 'Fay'];
  expect(found(runs(6, (run) => [`creates user ${people[run]}`]))).toEqual([]);
});

test('only the last 10 runs count', () => {
  const old = runs(5, (run) => [`order ${run} is saved`]);
  expect(found([...old, ...runs(10, () => ['adds an item'])])).toEqual([]);
});

test('a value that no rule knows gives no pattern', () => {
  const shards = (run: number) => [`case[${'abcde'[run]}]`];
  expect(found(runs(5, shards))).toMatchObject([{ family: 'case', suggestion: null }]);
});

test('no pattern is offered for a name that would make it take forever', () => {
  for (const tail of [
    (n: number) => `<n><n><n>x ${'1'.repeat(800 + n)}`,
    (n: number) => `${'y'.repeat(600)} ${n}`,
  ]) {
    const runs = [0, 1, 2, 3, 4].map((n) => ({
      runId: String(n),
      ids: [JSON.stringify(['s', 'c', tail(n)])],
    }));
    expect(unstableNames(runs)).toMatchObject([{ suggestion: null }]);
  }
});
