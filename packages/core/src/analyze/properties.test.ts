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
import { DEFAULT_SETTINGS, readSettings } from './settings.js';
import { statuses } from './status.js';

const TESTS = Array.from({ length: 6 }, (_, i) =>
  keyOf({ suite: 's', classname: 'c', name: `t${i}` }),
);

/** 9 passes make a test stable, so that histories this short can reach it. */
const SHORT = readSettings({ failureRate: 0.3 });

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

/** The last two runs are the current run and the rest is history, both given in this order. */
function analyzed(runs: readonly Run[], order: readonly number[] = [...runs.keys()]) {
  const records = runs.map(made);
  const record = (n: number) => records[n] as (typeof records)[number];
  const past = order.filter((n) => n < runs.length - 2);
  const current = order.filter((n) => n >= runs.length - 2).map(record);
  const history = merged(past.map((n) => recordOnly(record(n), 1)));
  return analyze(history, { current, settings: SHORT });
}

/** Runs of these outcomes. A run in which everything fails makes mass failures happen too. */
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
  // Without `size`, lists stay far shorter than `maxLength`.
  return fc.array(run, { minLength, maxLength: 30, size: 'max' });
}

const ANY: Letters[] = ['P', 'P', 'P', 'F', 'FP', 'S', 'A'];

test('a history of passes and skips is never flaky', async () => {
  await fc.assert(
    fc.property(runsOf(['P', 'P', 'S']), (runs) => {
      for (const one of statuses(built(runs), { settings: SHORT }).tests) {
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
        // The chosen test fails on one commit only and never passes there: not flaky yet.
        const past = before.map((run) => ({
          ...run,
          outcomes: run.outcomes.map((was, i): Letters => {
            if (i !== test) return was;
            if (run.commit === 'a') return 'F';
            return was === 'S' ? 'S' : 'P';
          }),
        }));
        const on = (letter: Letters, minute: number): Run => ({
          commit: 'new',
          os: 'Linux',
          image: '1',
          minute,
          outcomes: TESTS.map((_, i) => (i === test ? letter : 'P')),
        });
        const status = (runs: Run[]) =>
          statuses(built(runs), { settings: DEFAULT_SETTINGS }).tests.find(
            (t) => t.id === TESTS[test],
          )?.status;
        const [one, two]: [Letters, Letters] = failureFirst ? ['F', 'P'] : ['P', 'F'];
        expect(status(past)).not.toBe('flaky');
        expect(status([...past, on(one, 100), on(two, 101)])).toBe('flaky');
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
      expect(JSON.stringify(analyzed(runs, order))).toBe(JSON.stringify(analyzed(runs)));
    }),
  );
});

test('analyzing the same history twice gives the same bytes', async () => {
  await fc.assert(
    fc.property(runsOf(ANY, 3), (runs) => {
      expect(JSON.stringify(analyzed(runs))).toBe(JSON.stringify(analyzed(runs)));
    }),
  );
});

test('a test has one status', async () => {
  await fc.assert(
    fc.property(runsOf(ANY, 3), (runs) => {
      const { tests, counts, ambiguous } = analyzed(runs);
      const ids = [...tests.map((t) => t.id), ...ambiguous];
      expect(new Set(ids).size).toBe(ids.length);
      const byStatus = Object.values(counts.byStatus).reduce((sum, n) => sum + n, 0);
      expect(byStatus).toBe(counts.tests);
      expect(counts.tests + ambiguous.length).toBe(TESTS.length);
    }),
  );
});

test('a higher failure rate never needs more runs', async () => {
  // `fc.double` alone gives mostly tiny values, so ordinary rates are drawn as well.
  const rate = fc.oneof(
    fc.double({ min: 0, max: 1, noNaN: true }),
    fc.integer({ min: 1, max: 1000 }).map((n) => n / 1000),
  );
  const confidence = fc.double({ min: 0.5, max: 0.999, noNaN: true });
  await fc.assert(
    fc.property(rate, rate, confidence, (a, b, c) => {
      expect(runsNeeded(Math.max(a, b), c)).toBeLessThanOrEqual(runsNeeded(Math.min(a, b), c));
    }),
  );
});
