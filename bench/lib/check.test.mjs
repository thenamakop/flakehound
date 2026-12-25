import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { checkExecution, expectedFailures } from '../check.mjs';

const few = [
  { name: 't001', kind: 'broken', runner: 'vitest' },
  { name: 't002', kind: 'stable', runner: 'pytest' },
  { name: 't003', kind: 'fixed', runner: 'nextest' },
];
const at = { seed: 1, commit: 5, draw: 1 };

const pass = (name) => `<testcase classname="c" name="${name}"/>`;
const fail = (name) =>
  `<testcase classname="c" name="${name}"><failure message="m">m</failure></testcase>`;
const report = (...cases) =>
  `<?xml version="1.0"?><testsuites><testsuite name="s">${cases.join('')}</testsuite></testsuites>`;

describe('the outcome check', () => {
  let dir;
  const write = (vitest, pytest, nextest) => {
    writeFileSync(join(dir, 'vitest.xml'), report(...vitest));
    writeFileSync(join(dir, 'pytest.xml'), report(...pytest));
    writeFileSync(join(dir, 'nextest.xml'), report(...nextest));
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fv-check-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('accepts an execution that is what the seed says', () => {
    write([fail('t001')], [pass('test_t002')], [fail('t003')]);
    expect(() => checkExecution(dir, at, few)).not.toThrow();
  });

  test('stops at one changed outcome and names the test', () => {
    write([fail('t001')], [fail('test_t002')], [fail('t003')]);
    expect(() => checkExecution(dir, at, few)).toThrow('t002 (pytest.xml): passed expected');
  });

  test('a skipped test, a missing test and an extra test are differences', () => {
    write([fail('t001')], ['<testcase name="test_t002"><skipped/></testcase>'], [fail('t003')]);
    expect(() => checkExecution(dir, at, few)).toThrow('t002');
    write([fail('t001')], [pass('test_t002')], []);
    expect(() => checkExecution(dir, at, few)).toThrow('t003 (nextest.xml): failed expected');
    write([fail('t001'), pass('t009')], [pass('test_t002')], [fail('t003')]);
    expect(() => checkExecution(dir, at, few)).toThrow('t009');
  });
});

describe('what the seed says', () => {
  const tests = [
    { name: 'fixed', kind: 'fixed' },
    { name: 'regression', kind: 'regression' },
    { name: 'outage', kind: 'outage' },
  ];
  const failing = (commit, draw) => [...expectedFailures(tests, { seed: 1, commit, draw })];

  test('changes happen at their commits, and an outage only on the first draw', () => {
    expect(failing(29, 1)).toEqual(['fixed']);
    expect(failing(30, 1)).toEqual([]);
    expect(failing(59, 1)).toEqual([]);
    expect(failing(60, 1)).toEqual(['regression']);
    expect(failing(69, 2)).toEqual(['regression']);
    expect(failing(70, 1)).toEqual([]);
    expect(failing(76, 1)).toEqual(['outage']);
    expect(failing(76, 2)).toEqual([]);
  });

  test('random, timing and order tests fail as often as the design says', () => {
    const made = [
      { name: 'random', kind: 'random', p: 0.2 },
      { name: 'timing', kind: 'timing' },
      { name: 'setter', kind: 'setter', group: 'g' },
      { name: 'resetter', kind: 'resetter', group: 'g' },
      { name: 'victim', kind: 'victim', group: 'g' },
    ];
    const count = { random: 0, timing: 0, victim: 0, setter: 0, resetter: 0 };
    for (let commit = 100; commit < 30_100; commit++) {
      for (const name of expectedFailures(made, { seed: 2, commit, draw: 1 })) count[name]++;
    }
    expect(count.random / 30_000).toBeCloseTo(0.2, 2);
    expect(count.timing / 30_000).toBeCloseTo(0.1, 2);
    expect(count.victim / 30_000).toBeCloseTo(1 / 3, 2);
    expect([count.setter, count.resetter]).toEqual([0, 0]);
  });
});
