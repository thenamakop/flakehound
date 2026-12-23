import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { keyOf } from '../ingest/normalize.js';
import { parseJUnit } from '../ingest/parse.js';
import { parse, report, suite } from '../ingest/testing.js';
import { environmentOf, type Row, toRecord } from './record.js';
import { runInfo } from './testing.js';

const LINUX = { os: 'Linux', arch: 'X64' };
const cases = (body: string) => suite(body, 'cart');
const testcase = (name: string, inner = '', time = '') =>
  `<testcase classname="cart.test.ts" name="${name}"${time && ` time="${time}"`}>${inner}</testcase>`;

test('the example of design 2.7 is produced exactly', async () => {
  const job = await parse(
    cases(
      testcase('adds', '', '100') +
        testcase(
          'checkout',
          '<flakyFailure type="AssertionError" message="expected 500 to be 200" time="5.02"/>',
          '0.31',
        ) +
        testcase('empties', '', '45.87') +
        testcase('gifts', '<skipped/>'),
    ),
  );
  const matrix = environmentOf('{"shardTotal":4,"node":"24","shardIndex":2}', LINUX);
  const info = runInfo({
    key: {
      runId: '1658821493',
      runAttempt: 1,
      jobKey: {
        workflow: '.github/workflows/ci.yml',
        job: 'test',
        environment: matrix.environment,
      },
      shard: matrix.shard,
    },
    drift: { runnerImage: '20261214.1', fingerprint: null },
    jobDurationMs: 184_000,
  });

  const { record, list } = toRecord(job, info);

  // Compared as text, so that the order of the fields is checked too.
  expect(JSON.stringify(record, null, 2)).toBe(
    JSON.stringify(
      {
        v: 1,
        recordId: '6f0c1b1e-6a55-4f0e-9a0e-0d8a5b8f2c11',
        key: {
          runId: '1658821493',
          runAttempt: 1,
          jobKey: {
            workflow: '.github/workflows/ci.yml',
            job: 'test',
            environment: '{"node":"24"}',
          },
          shard: '{"shardIndex":2,"shardTotal":4}',
        },
        source: 'ci',
        commit: { sha: 'ffac537e6cbbf934b08745a378932722df287a53', from: 'checkout' },
        localChanges: null,
        platform: { os: 'Linux', arch: 'X64' },
        drift: { runnerImage: '20261214.1', fingerprint: null },
        startedAt: '2026-12-22T14:03:11Z',
        jobDurationMs: 184000,
        testTimeMs: 151200,
        runProblems: 0,
        idRules: { builtin: 1, repository: 'none' },
        fingerprintRules: 1,
        tests: {
          kind: 'reported',
          testList: 'eba1e3510b565597',
          rows: [
            {
              test: 1,
              kind: 'attempts',
              attempts: [
                { outcome: 'failed', fingerprint: '2e0d0188532dae50', durationMs: 5020 },
                { outcome: 'passed', fingerprint: null, durationMs: 310 },
              ],
              reported: 'passed',
            },
            { test: 3, kind: 'skipped' },
          ],
        },
      },
      null,
      2,
    ),
  );
  expect(list).toEqual(
    ['adds', 'checkout', 'empties', 'gifts'].map((name) =>
      keyOf({ suite: 'cart', classname: 'cart.test.ts', name }),
    ),
  );
});

describe('the environment (design 2.3)', () => {
  const of = (input: string | undefined, options = {}) => environmentOf(input, LINUX, options);

  test('the order of matrix keys does not matter, at any depth', () => {
    expect(of('{"os":"ubuntu","node":{"v":24,"arch":"x64"}}')).toEqual(
      of('{"node":{"arch":"x64","v":24},"os":"ubuntu"}'),
    );
  });

  test.each(['shard', 'shardIndex', 'shardTotal', 'split', 'partition', 'node_index'])(
    'the shard key %s is left out of the environment and kept as the shard',
    (key) => {
      expect(of(`{"node":24,"${key}":2}`)).toEqual({
        environment: '{"node":24}',
        shard: `{"${key}":2}`,
      });
    },
  );

  test.each([undefined, '', '  ', 'null', '{}', '{"shard":1}'])(
    'with nothing left (%s) it is the operating system and architecture',
    (input) => {
      expect(of(input).environment).toBe('{"arch":"X64","os":"Linux"}');
    },
  );

  test('the settings replace it and leave keys out', () => {
    expect(of('{"node":24,"seed":9,"shard":1}', { ignore: ['seed'] })).toEqual({
      environment: '{"node":24}',
      shard: '{"shard":1}',
    });
    expect(of('{"node":24,"shard":1}', { environmentKey: 'nightly' })).toEqual({
      environment: 'nightly',
      shard: '{"shard":1}',
    });
  });

  test('text that is no matrix is used as it is', () => {
    expect(of('ubuntu node 24').environment).toBe('ubuntu node 24');
  });

  test('a key called __proto__ is an ordinary key', () => {
    expect(of('{"__proto__":{"a":1}}').environment).toBe('{"__proto__":{"a":1}}');
  });
});

describe('a job without results', () => {
  const none = async (files: string[]) => {
    const job = await parseJUnit(files.map((xml, i) => report(`${i}.xml`, xml)));
    const { record, list } = toRecord(job, runInfo());
    expect(list).toEqual([]);
    return record.tests;
  };

  test.each([
    ['no-report', []],
    ['empty-report', [suite('')]],
    ['unreadable-report', ['<testsuite>']],
    ['unreadable-report', [suite('<testcase name="passes"/>'), '<testsuite>']],
  ])('%s', async (reason, files) => {
    expect(await none(files)).toEqual({ kind: 'none', reason });
  });
});

test('no message text is in the stored form', async () => {
  const secret = 'hunter2';
  const job = await parse(
    cases(
      testcase('a', `<failure type="${secret}" message="${secret}">${secret}</failure>`) +
        testcase('b', `<flakyFailure message="${secret}">${secret}</flakyFailure>`) +
        testcase('c', `<skipped message="${secret}">${secret}</skipped>`) +
        testcase('d', `<error message="${secret}"/>`) +
        testcase('d', `<error message="${secret}"/>`) +
        `<system-out>${secret}</system-out>`,
    ),
  );
  expect(JSON.stringify(toRecord(job, runInfo()))).not.toContain(secret);
});

// One testcase of each kind that a report can hold. Few names, so that ids are shared.
const KINDS = {
  passed: '',
  failed: '<failure message="boom"/>',
  error: '<error message="boom"/>',
  skipped: '<skipped/>',
  flaky: '<flakyFailure message="boom"/>',
  rerun: '<failure message="boom"/><rerunFailure message="boom"/>',
};
const reports = fc.array(
  fc.record({
    name: fc.integer({ min: 0, max: 12 }),
    kind: fc.constantFrom(...(Object.keys(KINDS) as (keyof typeof KINDS)[])),
  }),
  { minLength: 1, maxLength: 20 },
);

type Made = ReturnType<typeof toRecord>;
type Job = Awaited<ReturnType<typeof parse>>;

const failing = (outcome: string) => outcome === 'failed' || outcome === 'error';

describe('rules that must always hold (design 2.8)', () => {
  const property = (check: (made: Made, job: Job) => void) =>
    fc.assert(
      fc.asyncProperty(reports, async (generated) => {
        const xml = generated.map((c) => testcase(`t${c.name}`, KINDS[c.kind])).join('');
        const job = await parse(cases(xml));
        check(toRecord(job, runInfo()), job);
      }),
    );
  const rowsOf = ({ record }: Made): Row[] =>
    record.tests.kind === 'reported' ? record.tests.rows : [];

  test('1: an id appears once in a test list, and at most one row points to it', () =>
    property((made, job) => {
      const rows = rowsOf(made).map((row) => row.test);
      expect(new Set(made.list).size).toBe(made.list.length);
      expect(made.list).toEqual(job.tests.map((t) => keyOf(t.id)).sort());
      expect(new Set(rows).size).toBe(rows.length);
      expect(rows.every((n) => n >= 0 && n < made.list.length)).toBe(true);
    }));

  test('2: every attempts row has a failure', () =>
    property((made) => {
      for (const row of rowsOf(made)) {
        if (row.kind !== 'attempts') continue;
        expect(row.attempts.some((a) => failing(a.outcome))).toBe(true);
      }
    }));

  test('3: passes, failures, skips and ambiguous ids add up to the length of the list', () =>
    property((made, job) => {
      const rows = rowsOf(made);
      const of = (kind: Row['kind']) => rows.filter((row) => row.kind === kind).length;
      const kinds = job.tests.map((t) => {
        if (t.kind === 'ambiguous') return 'ambiguous';
        return t.attempts.some((a) => failing(a.outcome)) ? 'attempts' : t.attempts[0].outcome;
      });
      const inJob = (kind: string) => kinds.filter((k) => k === kind).length;
      expect(of('attempts')).toBe(inJob('attempts'));
      expect(of('skipped')).toBe(inJob('skipped'));
      expect(of('ambiguous')).toBe(inJob('ambiguous'));
      // A test that passed on its first attempt has no row.
      expect(made.list.length - rows.length).toBe(inJob('passed'));
    }));

  test('5: a record shares nothing with the report, so later changes do not reach it', () =>
    property((made, job) => {
      const before = JSON.stringify(made);
      for (const t of job.tests) {
        const attempts = t.kind === 'single' ? t.attempts : t.results;
        for (const attempt of attempts) Object.assign(attempt, { outcome: 'passed' });
        attempts.length = 0;
      }
      expect(JSON.stringify(made)).toBe(before);
    }));
});
