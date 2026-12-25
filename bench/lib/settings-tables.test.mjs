import { expect, test } from 'vitest';
import { costs, verdict } from './settings-tables.mjs';

const labels = { s1: 'stable', s2: 'stable', f1: 'order', b1: 'broken' };
const rows = (statuses, shape = 'b', seed = '1') =>
  Object.keys(labels).map((test, i) => ({ seed, shape, runs: '200', test, status: statuses[i] }));

test('what a value costs', () => {
  const of = rows(['stable', 'insufficient data', 'stable', 'broken']);
  const first = [
    { shape: 'b', test: 'b1', first_broken: '3' },
    { shape: 'b', test: 'b1', first_broken: '5' },
    { shape: 'b', test: 's1', first_broken: '' },
    // Another shape, which must not be counted.
    { shape: 'c', test: 'b1', first_broken: '9' },
  ];
  expect(costs(of, first, labels, 'b')).toEqual({
    stableCalledStable: '1/2',
    flakyCalledStable: '1/1',
    runsUntilBroken: '3 to 5',
  });
  expect(costs(of, [{ shape: 'b', test: 'b1', first_broken: '' }], labels, 'b')).toMatchObject({
    runsUntilBroken: 'never',
  });
});

test('the verdict on a value', () => {
  const better = rows(['insufficient data', 'insufficient data', 'flaky', 'broken']);
  const worse = rows(['flaky', 'insufficient data', 'flaky', 'broken']);
  const judge = (setting, value, was, is) => verdict(setting, value, was, is, labels);
  expect(judge('confidence', 0.9, worse, better)).toBe('passes the rule');
  expect(judge('confidence', 0.9, better, worse)).toBe('keep the default');
  expect(judge('massShare', 0.1, worse, better)).toBe('not decided here');
  // No healthy test here has two separate breakages, so a lower value shows no cost.
  expect(judge('suspectStreaks', 2, worse, better)).toBe('not proposed: its cost is not measured');
});
