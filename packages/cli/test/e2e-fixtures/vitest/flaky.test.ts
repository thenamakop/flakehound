import { expect, test } from 'vitest';

// Fails in runs 3, 6, 9 and so on of one `flakehound rerun` call, and passes outside one.
test('fails on every third run', () => {
  const run = Number(process.env.FLAKEHOUND_RUN_INDEX ?? 1);
  expect(run % 3).not.toBe(0);
});
