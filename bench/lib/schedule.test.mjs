import { describe, expect, test } from 'vitest';
import { executionsOf, seedWarning, shapes } from './schedule.mjs';

const OUTAGES = [20, 48, 76, 89];
const all = shapes(200);

describe('the three shapes of history', () => {
  test('each has 200 records, over 200, 160 and 100 commits', () => {
    const commits = (records) => new Set(records.map((r) => r.commit)).size;
    expect([all.a.length, all.b.length, all.c.length]).toEqual([200, 200, 200]);
    expect([commits(all.a), commits(all.b), commits(all.c)]).toEqual([200, 160, 100]);
  });

  test('a nightly run is a new run of draw 2, and a re-run is attempt 2 of the same run', () => {
    expect(all.b.slice(3, 5)).toEqual([
      { commit: 4, draw: 1, runId: 'r4', attempt: 1 },
      { commit: 4, draw: 2, runId: 'n4', attempt: 1 },
    ]);
    expect(all.c.slice(0, 2)).toEqual([
      { commit: 1, draw: 1, runId: 'r1', attempt: 1 },
      { commit: 1, draw: 2, runId: 'r1', attempt: 2 },
    ]);
  });

  test('a shorter history is the start of a longer one', () => {
    const short = shapes(20);
    for (const shape of ['a', 'b', 'c']) expect(short[shape]).toEqual(all[shape].slice(0, 20));
  });

  // The table of section 3 of the design.
  test.each([
    { shape: 'a', within: [0, 1, 2, 4, 4], twice: 0 },
    { shape: 'b', within: [0, 0, 1, 3, 4], twice: 3 },
    { shape: 'c', within: [0, 0, 1, 2, 4], twice: 4 },
  ])('outages in shape ($shape)', ({ shape, within, twice }) => {
    const outages = (n) =>
      all[shape].slice(0, n).filter((r) => r.draw === 1 && OUTAGES.includes(r.commit));
    expect([10, 20, 50, 100, 200].map((n) => outages(n).length)).toEqual(within);
    const ranTwice = OUTAGES.filter((c) => all[shape].filter((r) => r.commit === c).length === 2);
    expect(ranTwice).toHaveLength(twice);
  });

  test('315 executions make all three at 200 runs', () => {
    const made = executionsOf(200);
    expect(made).toHaveLength(315);
    expect(made.filter((e) => e.draw === 1)).toHaveLength(200);
    expect(executionsOf(20)).toHaveLength(32);
  });
});

describe('the warning about seeds that are kept for the report', () => {
  const reported = [3];

  test('is given when such a seed is used in a quick run, and only then', () => {
    expect(seedWarning([1, 3], { quick: true, reported })).toMatch(/seed 3.*reported numbers/);
    expect(seedWarning([1, 2], { quick: true, reported })).toBeNull();
    expect(seedWarning([3], { quick: false, reported })).toBeNull();
  });
});
