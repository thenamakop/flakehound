import { describe, expect, test } from 'vitest';
import { matrix, parseRaw, tables } from './metrics.mjs';

const labels = { t001: 'stable', t002: 'stable', t003: 'random-5', t004: 'broken' };
const HEADER = 'seed,shape,runs,test,status,any,mixed,flip';
const raw = (status, { seed = 1, runs = 10 } = {}) =>
  [HEADER, ...status.map((s, i) => `${seed},a,${runs},t00${i + 1},${s},0,0,0`), ''].join('\n');

describe('category against status', () => {
  test('counts each test once under its category and its status', () => {
    const rows = parseRaw(raw(['stable', 'insufficient data', 'flaky', 'broken']));
    expect(matrix(rows, labels)).toEqual({
      stable: { stable: 1, 'insufficient data': 1 },
      'random-5': { flaky: 1 },
      broken: { broken: 1 },
    });
  });

  test('a detector that calls everything flaky shows in the flaky column', () => {
    const rows = parseRaw(raw(['flaky', 'flaky', 'flaky', 'flaky']));
    expect(matrix(rows, labels)).toEqual({
      stable: { flaky: 2 },
      'random-5': { flaky: 1 },
      broken: { flaky: 1 },
    });
  });

  test('pools the seeds, and keeps shapes and numbers of runs apart', () => {
    const rows = [
      ...parseRaw(raw(['stable', 'stable', 'flaky', 'broken'])),
      ...parseRaw(raw(['stable', 'flaky', 'suspect', 'broken'], { seed: 2 })),
      ...parseRaw(raw(['stable', 'stable', 'flaky', 'broken'], { runs: 20 })),
    ];
    const { csv, markdown } = tables(rows, labels);
    expect(csv).toContain(
      'shape,runs,category,tests,broken,flaky,suspect,insufficient data,stable\n',
    );
    expect(csv).toContain('a,10,stable,4,0,1,0,0,3\n');
    expect(csv).toContain('a,10,random-5,2,0,1,1,0,0\n');
    expect(csv).toContain('a,20,stable,2,0,0,0,0,2\n');
    expect(markdown).toContain('Shape (a), 10 runs');
  });

  test('seeds of two groups are refused', () => {
    const groups = { settings: [1, 2], reported: [3] };
    const of = (...seeds) => seeds.flatMap((seed) => parseRaw(raw(['stable'], { seed })));
    expect(() => tables(of(1, 2), labels, groups)).not.toThrow();
    expect(() => tables(of(1, 3), labels, groups)).toThrow('not all of one group');
  });

  test('a test without a label stops it', () => {
    expect(() => matrix(parseRaw(raw(['stable'])), {})).toThrow('t001');
  });
});
