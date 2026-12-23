import { describe, expect, test } from 'vitest';
import type { History } from '../history/format.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import type { Row } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { environmentDependent } from './environment.js';
import { DEFAULT_SETTINGS, readSettings } from './settings.js';
import { statuses } from './status.js';

const LIST = ['["s","c","t"]'];
const ID = LIST[0] as string;

/** One run per letter, run `i` on commit `c<i>`: `P`, `F`, `M` for a fail and a retry pass, `-` not run. */
function history(environment: string, letters: string, job = 'test'): History {
  const records = [...letters].flatMap((letter, i) => {
    if (letter === '-') return [];
    const attempts = [...(letter === 'M' ? 'FP' : letter)].map((l) => ({
      outcome: l === 'P' ? ('passed' as const) : ('failed' as const),
      fingerprint: l === 'P' ? null : 'f',
      durationMs: 1,
    }));
    const rows: Row[] =
      letter === 'P' ? [] : [{ test: 0, kind: 'attempts', attempts, reported: 'failed' }];
    const base = madeRecord(i).record.key;
    const key = { ...base, jobKey: { ...base.jobKey, job, environment } };
    const commit = { sha: `c${i}`, from: 'checkout' as const };
    return [recordOnly(madeRecord(i, { key, commit }, rows, LIST), 1)];
  });
  return mergeHistories(records as [History, ...History[]]);
}

const found = (histories: History[], settings = DEFAULT_SETTINGS) =>
  environmentDependent(histories, { settings }).get(ID);

describe('the environment check of design 4.6', () => {
  test('always fails in one and passes elsewhere on 3 shared commits', () => {
    const windows = history('windows-latest', 'FFF');
    const all = [history('ubuntu-latest', 'PPP'), windows, history('macos-latest', 'PPP')];
    expect(found(all)).toEqual({
      environment: 'windows-latest',
      text: 'fails on windows-latest: 3 of 3; passes elsewhere: 0 of 6 failed',
    });
    // It only adds a message: the status in the failing environment comes from its own rules.
    expect(statuses(windows, { settings: DEFAULT_SETTINGS }).tests[0]?.status).toBe('broken');
  });

  test('fewer than 3 shared commits give no result', () => {
    expect(found([history('a', 'FF'), history('b', 'PP')])).toBeUndefined();
    expect(found([history('a', 'FFF'), history('b', 'PP-')])).toBeUndefined();
    expect(found([history('a', 'FFF')])).toBeUndefined();
  });

  test('only the last commits count', () => {
    expect(found([history('a', 'PFFF'), history('b', 'PPPP')])?.environment).toBe('a');
    expect(found([history('a', 'FFFP'), history('b', 'PPPP')])).toBeUndefined();
    expect(found([history('a', 'FFF'), history('b', 'FPP')])).toBeUndefined();
    expect(found([history('a', 'FMF'), history('b', 'PPP')])).toBeUndefined();
    const four = readSettings({ environmentCommits: 4 });
    expect(found([history('a', 'PFFF'), history('b', 'PPPP')], four)).toBeUndefined();
  });

  test('other jobs are never compared', () => {
    expect(found([history('a', 'FFF'), history('b', 'PPP', 'other')])).toBeUndefined();
  });
});
