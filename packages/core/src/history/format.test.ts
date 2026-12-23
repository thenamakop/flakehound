import { describe, expect, test } from 'vitest';
import { type History, readHistory, writeHistory } from './format.js';
import { mergeHistories, recordOnly } from './merge.js';
import { listName, type Row } from './record.js';
import { IDS, madeRecord } from './testing.js';

const rows: Row[] = [
  {
    test: 1,
    kind: 'attempts',
    attempts: [
      { outcome: 'failed', fingerprint: 'b27a7e42ca964b09', durationMs: 5020 },
      { outcome: 'passed', fingerprint: null, durationMs: 310 },
    ],
    reported: 'passed',
  },
  {
    test: 2,
    kind: 'ambiguous',
    outcomes: [{ outcome: 'error', fingerprint: null, durationMs: 1 }],
  },
  { test: 3, kind: 'skipped' },
];

const full: History = {
  ...recordOnly(madeRecord(2, {}, rows), 1),
  kind: 'full',
  cutoff: {
    startedAt: '2026-11-30T00:00:00.000Z',
    runId: '999',
    runAttempt: 1,
    shard: null,
    recordId: 'r',
  },
  oldRuns: 7,
  old: new Map([
    [
      IDS[0] as string,
      {
        passed: 6,
        failed: 1,
        firstSeen: '2026-06-01',
        evidence: {
          commit: 'abc',
          date: '2026-07-01T00:00:00Z',
          fingerprint: null,
          rules: 1,
          passes: 3,
        },
      },
    ],
  ]),
};

const read = (text: string) => {
  const result = readHistory(text);
  if ('skipped' in result) throw new Error(result.skipped);
  return result.history;
};

test('a history comes back as it was written', () => {
  const text = writeHistory(full);
  expect(read(text)).toEqual(full);
  expect(writeHistory(read(text))).toBe(text);
});

test('the lines are in the order of design 8.2', () => {
  const lines = writeHistory(full).trimEnd().split('\n');
  expect(lines[0]).toMatch(/^\{"v":1,"kind":"full","generation":1,"jobKey":/);
  expect(lines.slice(1, 5)).toEqual(IDS);
  expect(lines[5]).toBe(`{"list":"${listName(IDS)}","bits":"Dw=="}`);
  expect(lines[6]).toMatch(/^\{"old":0,"passed":6,"failed":1,/);
  expect(lines[7]).toBe(JSON.stringify(full.records[0]));
  expect(lines).toHaveLength(8);
});

test('the same content gives the same bytes, whatever the order it was built in', () => {
  const a = recordOnly(madeRecord(1, {}, [], IDS.slice(0, 2)), 1);
  const b = recordOnly(madeRecord(2), 1);
  expect(writeHistory(mergeHistories([a, b]))).toBe(writeHistory(mergeHistories([b, a])));
});

describe('a file that can not be used is skipped with a reason', () => {
  const good = writeHistory(full);
  const lines = good.trimEnd().split('\n');
  const changed = (line: number, change: (text: string) => string) =>
    `${lines.map((l, i) => (i === line ? change(l) : l)).join('\n')}\n`;
  const replace = (line: number, from: string, to: string) =>
    changed(line, (l) => {
      expect(l).toContain(from);
      return l.replace(from, to);
    });

  test.each([
    ['nothing', ''],
    ['a cut line', good.slice(0, -20)],
    ['no header', `${lines.slice(1).join('\n')}\n`],
    ['a header without a field', replace(0, '"generation":1,', '')],
    ['an unknown field', replace(0, '"kind"', '"extra":1,"kind"')],
    ['a record-only file with old counts', replace(0, '"kind":"full"', '"kind":"record"')],
    ['ids out of order', `${[lines[0], lines[2], lines[1], ...lines.slice(3)].join('\n')}\n`],
    ['an id that is not three texts', replace(1, '"adds"', '1')],
    ['a list with another name', replace(5, listName(IDS), '0000000000000000')],
    ['a list with a bit too many', replace(5, 'Dw==', 'Hw==')],
    ['counts for a test that is not there', replace(6, '"old":0', '"old":4')],
    ['a negative count', replace(6, '"passed":6', '"passed":-1')],
    ['an unknown outcome', replace(7, '"outcome":"error"', '"outcome":"crashed"')],
    ['an attempts row without a failure', replace(7, '"outcome":"failed"', '"outcome":"skipped"')],
    ['a row beyond the list', replace(7, '{"test":3,', '{"test":4,')],
    ['two rows for one test', replace(7, '{"test":3,', '{"test":2,')],
    ['a missing list', replace(7, `"testList":"${listName(IDS)}"`, '"testList":"x"')],
    ['a record of another job', replace(7, '"job":"test"', '"job":"lint"')],
    ['a start time that is no time', replace(7, '"startedAt":"2026', '"startedAt":"then 2026')],
    ['one record twice', `${[...lines, lines[7]].join('\n')}\n`],
    ['lines in the wrong order', `${[...lines, lines[1]].join('\n')}\n`],
  ])('%s', (_case, text) => {
    const result = readHistory(text);
    expect(result).toEqual({ skipped: expect.stringMatching(/^damaged history, line \d+: ./) });
  });

  test('a long field name is cut in the reason', () => {
    const result = readHistory(replace(0, '"kind"', `"${'x'.repeat(10_000)}":1,"kind"`));
    expect('skipped' in result && result.skipped.length).toBeLessThan(150);
  });

  test('a history of another job', () => {
    const jobKey = { ...full.jobKey, job: 'lint' };
    expect(readHistory(good, { jobKey })).toEqual({ skipped: 'history is of another job' });
    expect(readHistory(good, { jobKey: { ...full.jobKey } })).toHaveProperty('history');
  });

  test('a newer format', () => {
    expect(readHistory(replace(0, '"v":1', '"v":2'))).toEqual({
      skipped: 'history was written by a newer flakeverdict; update this one',
    });
  });

  test('another generation', () => {
    expect(readHistory(good, { generation: 2 })).toEqual({
      skipped: 'history is of generation 1, and the current one is 2',
    });
    expect(readHistory(good, { generation: 1 })).toHaveProperty('history');
  });
});
