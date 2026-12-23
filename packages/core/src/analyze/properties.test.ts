// Rules that hold for every history, across the classification (design 4 and 5).
import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import type { History } from '../history/format.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import type { Row, StoredAttempt } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { keyOf } from '../ingest/normalize.js';
import { analyze } from './analyze.js';
import { runsNeeded } from './confidence.js';
import { DEFAULT_SETTINGS } from './settings.js';
import { statuses } from './status.js';

const TESTS = Array.from({ length: 6 }, (_, i) =>
  keyOf({ suite: 's', classname: 'c', name: `t${i}` }),
);

/** `F` fails, `FP` fails and passes a retry, `S` is skipped, `A` is ambiguous. */
type Letters = 'P' | 'F' | 'FP' | 'S' | 'A';

interface Run {
  commit: string;
  os: string;
  image: string | null;
  /** Start time. Several runs can have the same one. */
  minute: number;
  outcomes: Letters[];
}

const attempt = (letter: string): StoredAttempt => ({
  outcome: letter === 'P' ? 'passed' : 'failed',
  fingerprint: letter === 'P' ? null : 'f',
  durationMs: 1000,
});

function rowsOf(outcomes: readonly Letters[]): Row[] {
  return outcomes.flatMap((letters, i): Row[] => {
    if (letters === 'P') return [];
    if (letters === 'S') return [{ test: i, kind: 'skipped' }];
    if (letters === 'A') {
      return [{ test: i, kind: 'ambiguous', outcomes: [attempt('F'), attempt('P')] }];
    }
    const attempts = [...letters].map(attempt);
    return [
      { test: i, kind: 'attempts', attempts, reported: letters === 'F' ? 'failed' : 'passed' },
    ];
  });
}

/** Run number `n`: its own run id and record id. */
const made = (run: Run, n: number) =>
  madeRecord(
    n,
    {
      commit: { sha: run.commit, from: 'checkout' },
      platform: { os: run.os, arch: 'X64' },
      drift: { runnerImage: run.image, fingerprint: null },
      startedAt: new Date(Date.UTC(2026, 11, 1, 0, run.minute)).toISOString(),
      jobDurationMs: 60_000,
    },
    rowsOf(run.outcomes),
    TESTS,
  );

const merged = (histories: History[]) => mergeHistories(histories as [History, ...History[]]);
const built = (runs: readonly Run[]): History =>
  merged(runs.map((run, n) => recordOnly(made(run, n), 1)));

/** A history of such runs. A run in which everything fails makes mass failures happen too. */
function runsOf(letters: Letters[], minLength = 1): fc.Arbitrary<Run[]> {
  const some = fc.array(fc.constantFrom(...letters), {
    minLength: TESTS.length,
    maxLength: TESTS.length,
  });
  const all = fc.constant(TESTS.map((): Letters => (letters.includes('F') ? 'F' : 'P')));
  const run = fc.record({
    commit: fc.constantFrom('a', 'b', 'c', 'd'),
    os: fc.constantFrom('Linux', 'Linux', 'Windows'),
    image: fc.constantFrom(null, '1', '2'),
    minute: fc.integer({ min: 0, max: 30 }),
    outcomes: fc.oneof({ weight: 9, arbitrary: some }, { weight: 1, arbitrary: all }),
  });
  return fc.array(run, { minLength, maxLength: 30 });
}

const ANY: Letters[] = ['P', 'P', 'P', 'F', 'FP', 'S', 'A'];

test('a history of passes and skips is never flaky', async () => {
  await fc.assert(
    fc.property(runsOf(['P', 'P', 'S']), (runs) => {
      for (const one of statuses(built(runs), { settings: DEFAULT_SETTINGS }).tests) {
        expect(['stable', 'insufficient data']).toContain(one.status);
        expect(one.evidence).toBeNull();
      }
    }),
  );
});

test('a pass and a failure on one new commit and job make a test flaky', async () => {
  const added = fc.record({
    test: fc.integer({ min: 0, max: TESTS.length - 1 }),
    failureFirst: fc.boolean(),
  });
  await fc.assert(
    fc.property(
      runsOf(['P', 'P', 'P', 'F', 'FP', 'S']),
      added,
      (before, { test, failureFirst }) => {
        const on = (letter: Letters, minute: number): Run => ({
          commit: 'new',
          os: 'Linux',
          image: '1',
          minute,
          outcomes: TESTS.map((_, i) => (i === test ? letter : 'P')),
        });
        const [one, two]: [Letters, Letters] = failureFirst ? ['F', 'P'] : ['P', 'F'];
        const history = built([...before, on(one, 100), on(two, 101)]);
        const found = statuses(history, { settings: DEFAULT_SETTINGS }).tests;
        expect(found.find((t) => t.id === TESTS[test])?.status).toBe('flaky');
      },
    ),
  );
});

test('the order in which runs are given changes nothing', async () => {
  const shuffled = runsOf(ANY, 3).chain((runs) =>
    fc.tuple(
      fc.constant(runs),
      fc.shuffledSubarray([...runs.keys()], { minLength: runs.length, maxLength: runs.length }),
    ),
  );
  await fc.assert(
    fc.property(shuffled, ([runs, order]) => {
      const records = runs.map(made);
      const record = (n: number) => records[n] as (typeof records)[number];
      // The last two are the current run; the rest is history.
      const report = (indexes: number[]) => {
        const past = indexes.filter((n) => n < runs.length - 2);
        const current = indexes.filter((n) => n >= runs.length - 2);
        const history = merged(past.map((n) => recordOnly(record(n), 1)));
        return JSON.stringify(analyze(history, { current: current.map(record) }));
      };
      expect(report(order)).toBe(report([...runs.keys()]));
    }),
  );
});

test('analyzing the same history twice gives the same bytes', async () => {
  await fc.assert(
    fc.property(runsOf(ANY), (runs) => {
      const history = built(runs);
      expect(JSON.stringify(analyze(history))).toBe(JSON.stringify(analyze(history)));
    }),
  );
});

test('a test has one status', async () => {
  await fc.assert(
    fc.property(runsOf(ANY), (runs) => {
      const { tests, counts, ambiguous } = analyze(built(runs));
      const ids = [...tests.map((t) => t.id), ...ambiguous];
      expect(new Set(ids).size).toBe(ids.length);
      const byStatus = Object.values(counts.byStatus).reduce((sum, n) => sum + n, 0);
      expect(byStatus).toBe(counts.tests);
      expect(counts.tests + ambiguous.length).toBe(TESTS.length);
    }),
  );
});

test('a higher failure rate never needs more runs', async () => {
  const rate = fc.double({ min: 0, max: 1, noNaN: true });
  const confidence = fc.double({ min: 0.5, max: 0.999, noNaN: true });
  await fc.assert(
    fc.property(rate, rate, confidence, (a, b, c) => {
      expect(runsNeeded(Math.max(a, b), c)).toBeLessThanOrEqual(runsNeeded(Math.min(a, b), c));
    }),
  );
});
