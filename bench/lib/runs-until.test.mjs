import { expect, test } from 'vitest';
import { runsUntil } from './runs-until.mjs';

const labels = { a: 'random-5', b: 'random-5', c: 'stable' };
const row = (test, shape, first_flaky, first_suspect, seed = '1') => ({
  seed,
  shape,
  test,
  first_failed: '',
  first_flaky,
  first_suspect,
});
const of = (rows) =>
  runsUntil(rows, labels).map((r) => [
    r.shape,
    r.category,
    r.tests,
    r.flaky_median,
    r.flaky_not_by_200,
    r.suspect_median,
    r.suspect_not_by_200,
  ]);

// Two seeds of two tests. A test never called comes after every run number.
test('the median is over all tests, and a test never called is "not by 200"', () => {
  const rows = [
    row('a', 'b', '5', ''),
    row('b', 'b', '10', ''),
    row('a', 'b', '', '7', '2'),
    row('b', 'b', '15', '', '2'),
    // Not a flaky category.
    row('c', 'b', '3', '3'),
  ];
  // flaky: 5, 10, 15, never. suspect: 7 and three times never.
  expect(of(rows)).toEqual([['b', 'random-5', 4, '12.5', 1, 'not by 200', 3]]);
});

// With an even count, one of the two middle tests is enough to make it "not by 200".
test('a median that falls on a test never called has no number, and shapes stay apart', () => {
  const rows = [row('a', 'a', '', '40'), row('b', 'a', '', '41'), row('a', 'b', '5', '')];
  rows.push(row('b', 'b', '', ''));
  expect(of(rows)).toEqual([
    ['a', 'random-5', 2, 'not by 200', 2, '40.5', 0],
    ['b', 'random-5', 2, 'not by 200', 1, 'not by 200', 2],
  ]);
});
