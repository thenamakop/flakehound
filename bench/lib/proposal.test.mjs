import { expect, test } from 'vitest';
import { passes } from './proposal.mjs';

const seeds = (...pairs) => pairs.map(([precision, recall]) => ({ precision, recall }));
const byDefault = {
  flaky: seeds([0.5, 0.5], [0.6, 0.6]),
  either: seeds([0.5, 0.5], [0.6, 0.6]),
};

test('a value passes only if it is better in every seed and worse in none', () => {
  const judge = (flaky, either = byDefault.either, accused = []) =>
    passes(byDefault, { flaky, either }, accused);
  expect(judge(seeds([0.5, 0.6], [0.6, 0.7]))).toBe(true);
  // A tie in one seed is not better.
  expect(judge(seeds([0.5, 0.6], [0.6, 0.6]))).toBe(false);
  // Worse in one seed of another view.
  expect(judge(seeds([0.5, 0.6], [0.6, 0.7]), seeds([0.4, 0.5], [0.6, 0.6]))).toBe(false);
  expect(judge(seeds([0.5, 0.6], [0.6, 0.7]), byDefault.either, ['stable'])).toBe(false);
  expect(judge(byDefault.flaky)).toBe(false);
});
