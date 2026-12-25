import { describe, expect, test } from 'vitest';
import { executionsOf, Refusal, seedsFor, shapes } from './schedule.mjs';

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

describe('which seeds a run may use', () => {
  // Made-up groups: no test names a seed that is kept for the reported numbers.
  const groups = { settings: [1, 2], reported: [3, 4] };
  const chosen = (asked) => seedsFor({ quick: false, frozen: null, groups, ...asked });
  const frozen = JSON.stringify({
    suspectStreaks: 3,
    brokenAfter: 3,
    failureRate: 0.05,
    confidence: 0.95,
    massMinFailures: 5,
    massShare: 0.2,
    recurringRuns: 3,
  });

  test('a full run needs a group, and takes all its seeds or some of them', () => {
    expect(() => chosen({})).toThrow(/--group settings or --group reported/);
    expect(() => chosen({ group: 'both' })).toThrow(/--group settings or --group reported/);
    expect(chosen({ group: 'settings' })).toEqual({ seeds: [1, 2], settings: {} });
    expect(chosen({ group: 'settings', seeds: [2] }).seeds).toEqual([2]);
    expect(() => chosen({ group: 'settings', seeds: [1, 3] })).toThrow(/not of the settings group/);
  });

  test('a quick run uses the settings seeds only', () => {
    expect(chosen({ quick: true }).seeds).toEqual([1]);
    expect(chosen({ quick: true, seeds: [2] }).seeds).toEqual([2]);
    expect(() => chosen({ quick: true, seeds: [3] })).toThrow(/--quick/);
    expect(() => chosen({ quick: true, group: 'reported', frozen })).toThrow(/--quick/);
  });

  test('the reported seeds need the frozen settings, and are measured with them', () => {
    expect(() => chosen({ group: 'reported' })).toThrow(/frozen-settings\.json/);
    expect(chosen({ group: 'reported', frozen })).toEqual({
      seeds: [3, 4],
      settings: JSON.parse(frozen),
    });
    expect(chosen({ group: 'reported', frozen }).settings.failureRate).toBe(0.05);
  });

  test('settings are varied on the settings group only', () => {
    expect(chosen({ group: 'settings', sweep: true }).seeds).toEqual([1, 2]);
    expect(() => chosen({ group: 'reported', sweep: true, frozen })).toThrow(/--sweep/);
    expect(() => chosen({ quick: true, sweep: true })).toThrow(/--sweep/);
  });

  test('the frozen file names the seven settings and nothing else', () => {
    const { recurringRuns: _, ...six } = JSON.parse(frozen);
    const bad = [
      JSON.stringify(six),
      JSON.stringify({ ...JSON.parse(frozen), totalShare: 0.8 }),
      'not json',
      '[]',
    ];
    for (const text of bad) {
      expect(() => chosen({ group: 'reported', frozen: text })).toThrow(Refusal);
    }
  });
});
