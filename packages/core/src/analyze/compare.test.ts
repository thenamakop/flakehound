import { describe, expect, test } from 'vitest';
import type { RunRecord } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { compareRecords } from './compare.js';

const record = (n: number, changes: Partial<RunRecord> = {}) => madeRecord(n, changes).record;
const a = record(1);
/** Another run of the same commit and job. */
const other = (changes: Partial<RunRecord> = {}) => record(2, changes);
const job = (environment: string, name = 'test') => ({
  key: { ...other().key, jobKey: { ...a.key.jobKey, job: name, environment } },
});
const local = (n: number, runId: string, runAttempt: number, sha = 'x') =>
  record(n, {
    source: 'local',
    commit: { sha, from: 'checkout' },
    key: { ...a.key, runId, runAttempt },
  });
const image = (runnerImage: string | null, fingerprint: string | null = null) => ({
  drift: { runnerImage, fingerprint },
});
const elsewhere = { commit: { sha: 'another', from: 'checkout' as const } };
const windows = { platform: { os: 'Windows', arch: 'X64' } };
const changed = { localChanges: { diffHash: 'd1' } };

// One test or more for each row of design 2.5, from the top.
describe('the comparison table', () => {
  test('an ambiguous or colliding result is never compared', () => {
    expect(compareRecords(a, other(), true)).toEqual({ use: 'never' });
    // The first match wins: even within one record.
    expect(compareRecords(a, a, true)).toEqual({ use: 'never' });
  });

  test('a retry within one report is definitive', () => {
    expect(compareRecords(a, a).use).toBe('definitive');
  });

  test('two iterations of one rerun call are definitive, whatever else differs', () => {
    expect(compareRecords(local(1, 'r', 1, 'x'), local(2, 'r', 2, 'y')).use).toBe('definitive');
  });

  test('a local result is not compared across calls or with CI', () => {
    expect(compareRecords(local(1, 'r', 1), local(2, 's', 1))).toEqual({ use: 'never' });
    expect(compareRecords(a, local(2, a.key.runId, 2))).toEqual({ use: 'never' });
  });

  test.each([
    ['another commit', other(elsewhere)],
    ['an unknown commit', other({ commit: null })],
    ['another commit and environment', other({ ...elsewhere, ...job('n') })],
  ])('%s: statistics only', (_case, b) => {
    expect(compareRecords(a, b)).toEqual({ use: 'statistics' });
  });

  test('another environment: only the environment check', () => {
    expect(compareRecords(a, other(job('node 22')))).toEqual({ use: 'environment' });
    expect(compareRecords(a, other({ ...job('node 22'), ...windows }))).toEqual({
      use: 'environment',
    });
  });

  test.each([
    ['operating system', other(windows)],
    ['architecture', other({ platform: { os: 'Linux', arch: 'ARM64' } })],
    ['local changes', other(changed)],
    ['operating system and image', other({ ...windows, ...image('2') })],
  ])('another %s: statistics only', (_case, b) => {
    expect(compareRecords(record(1, image('1')), b)).toEqual({ use: 'statistics' });
  });

  test.each([
    ['runner image', image('1'), image('2')],
    ['environment fingerprint', image('1', 'a'), image('1', 'b')],
  ])('another %s: statistics, with the fact', (_case, one, two) => {
    expect(compareRecords(record(1, one), other(two))).toEqual({
      use: 'statistics',
      fact: 'outcome changed together with the runner image or environment',
    });
  });

  test.each([
    ['both images', image('1'), image('1'), true],
    ['both fingerprints', image(null, 'a'), image(null, 'a'), true],
    ['one side', image('1'), image(null), false],
    ['neither', image(null), image(null), false],
  ])('another run or attempt is definitive (%s)', (_case, one, two, driftChecked) => {
    const expected = { use: 'definitive', driftChecked };
    expect(compareRecords(record(1, one), other(two))).toEqual(expected);
    const attempt = other({ ...two, key: { ...a.key, runAttempt: 2 } });
    expect(compareRecords(record(1, one), attempt)).toEqual(expected);
  });

  test.each([
    ['another shard of the same attempt', other({ key: { ...a.key, shard: 's2' } })],
    ['another job', other(job(a.key.jobKey.environment, 'lint'))],
  ])('%s: statistics only', (_case, b) => {
    expect(compareRecords(a, b)).toEqual({ use: 'statistics' });
  });
});
