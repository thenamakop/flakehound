// The statistics against numbers from another language and library (design 5). See
// test/fixtures/reference/PROVENANCE.md.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { History } from '../history/format.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import { IDS, madeRecord } from '../history/testing.js';
import { lowerLimit, rerunBudget, runsNeeded, upperLimit, wilson, zScore } from './confidence.js';
import { DEFAULT_SETTINGS } from './settings.js';
import { statuses } from './status.js';

interface Case {
  failures: number;
  runs: number;
  confidence: number;
  z: number;
  low: number;
  high: number;
  upperLimit: number;
  lowerLimit: number;
  rerunBudget: number;
  rate: number;
  neededConfidence: number;
  runsNeeded: number;
  sequence: { runs: string; passes: number; failures: number; streaks: number };
}

const { cases } = JSON.parse(
  readFileSync(new URL('../../test/fixtures/reference/reference.json', import.meta.url), 'utf8'),
) as { cases: Case[] };

/** One run for each letter, each on its own commit. */
function sampled(letters: string) {
  const records = [...letters].map((letter, n) => {
    const failed = { outcome: 'failed' as const, fingerprint: 'f', durationMs: 1 };
    const rows =
      letter === 'F'
        ? [{ test: 0, kind: 'attempts' as const, attempts: [failed], reported: failed.outcome }]
        : [];
    const changes = { commit: { sha: `c${n}`, from: 'checkout' as const } };
    return recordOnly(madeRecord(n, changes, rows, [IDS[0] as string]), 1);
  });
  const history = mergeHistories(records as [History, ...History[]]);
  const [only] = statuses(history, { settings: DEFAULT_SETTINGS }).tests;
  if (!only) throw new Error('no test');
  return only;
}

test('every number is within 1e-9 of the independent reference', () => {
  expect(cases).toHaveLength(20);
  const compared = cases.flatMap((c) => {
    const range = wilson(c.failures, c.runs, c.confidence);
    const sample = sampled(c.sequence.runs);
    const settings = { ...DEFAULT_SETTINGS, confidence: c.confidence };
    const pairs: [string, number, number][] = [
      ['z', zScore(c.confidence), c.z],
      ['wilson low', range.low, c.low],
      ['wilson high', range.high, c.high],
      ['upper limit', upperLimit(c.runs, c.confidence), c.upperLimit],
      ['lower limit', lowerLimit(c.runs, c.confidence), c.lowerLimit],
      ['rerun budget', rerunBudget(c.failures, c.runs, settings), c.rerunBudget],
      ['runs needed', runsNeeded(c.rate, c.neededConfidence), c.runsNeeded],
      ['passes', sample.passes, c.sequence.passes],
      ['failures', sample.failures, c.sequence.failures],
      ['streaks', sample.streaks, c.sequence.streaks],
    ];
    return pairs.map(([what, ours, theirs]) => ({
      what: `${what} of ${c.failures}/${c.runs}, ${c.sequence.runs}`,
      difference: Math.abs(ours - theirs),
    }));
  });
  const [worst] = [...compared].sort((a, b) => b.difference - a.difference);
  console.log(
    `${compared.length} numbers compared; maximum absolute difference ${worst?.difference} (${worst?.what})`,
  );
  expect(worst?.difference, worst?.what).toBeLessThanOrEqual(1e-9);
});
