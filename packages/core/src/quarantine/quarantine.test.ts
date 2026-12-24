// The quarantine file, and which reported failures its entries cover (design 9.6 and 11.2).
import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import type { ParsedJob, TestResult } from '../ingest/model.js';
import { keyOf } from '../ingest/normalize.js';
import { formatQuarantine, parseQuarantine, type QuarantineEntry } from './file.js';
import { testsFailed } from './gate.js';
import { matchFailures } from './match.js';

const entry = (name: string, change: Partial<QuarantineEntry> = {}): QuarantineEntry => ({
  id: ['s', 'c', name],
  file: 'src/a.test.ts',
  reason: 'times out',
  owner: 'alex',
  addedAt: '2026-12-01',
  expiresAt: '2027-01-01',
  ...change,
});

const failed = (name: string, file: string | null = 'src/a.test.ts'): TestResult => ({
  kind: 'single',
  id: { suite: 's', classname: 'c', name },
  file,
  attempts: [
    { outcome: 'failed', durationMs: 1, failure: { type: '', message: 'boom', body: '' } },
  ],
  reported: 'failed',
});

const job = (tests: TestResult[], change: Partial<ParsedJob> = {}): ParsedJob => ({
  tests,
  problems: [],
  missing: [],
  notTests: 0,
  reports: [{ report: 'r.xml', dialect: 'vitest', reason: '' }],
  warnings: [],
  rejected: [],
  ...change,
});

const kinds = (parsed: ParsedJob, entries: QuarantineEntry[], today = '2026-12-23') =>
  matchFailures(parsed, entries, { today }).map((f) => f.match.kind);

describe('the file', () => {
  test('is written in one order, and reads back', () => {
    const entries = [entry('b'), entry('a', { file: null })];
    const text = formatQuarantine(entries);
    expect(text).toBe(formatQuarantine([...entries].reverse()));
    expect(parseQuarantine(text).map((e) => e.id[2])).toEqual(['a', 'b']);
    expect(parseQuarantine(text)[0]).toEqual(entry('a', { file: null }));
    expect(text).not.toContain('"file": null');
    expect(text.endsWith('}\n')).toBe(true);
  });

  test('shows characters that a reviewer could not see', () => {
    const name = 'a\u202eb\u009b';
    const text = formatQuarantine([entry(name)]);
    expect(text).toContain('a\\u202eb\\u009b');
    expect(parseQuarantine(text)[0]?.id[2]).toBe(name);
  });

  const good = JSON.parse(formatQuarantine([entry('a')])) as { entries: object[] };
  const withEntry = (change: object) =>
    JSON.stringify({ version: 1, entries: [{ ...good.entries[0], ...change }] });

  test.each([
    ['not JSON', '{'],
    ['another version', '{"version":2,"entries":[]}'],
    ['no entries', '{"version":1}'],
    ['an unknown key', '{"version":1,"entries":[],"all":true}'],
    ['an unknown key in an entry', withEntry({ always: true })],
    ['a short id', withEntry({ id: ['s', 'a'] })],
    ['no reason', withEntry({ reason: '' })],
    ['no owner', withEntry({ owner: undefined })],
    ['no expiry date', withEntry({ expiresAt: undefined })],
    ['a date that does not exist', withEntry({ expiresAt: '2027-02-30' })],
    ['a date in another form', withEntry({ expiresAt: 'never' })],
  ])('%s is an error', (_, text) => {
    expect(() => parseQuarantine(text)).toThrow();
  });
});

describe('matching', () => {
  test('an active entry with the same id and file covers a failure', () => {
    expect(kinds(job([failed('a')]), [entry('a')])).toEqual(['quarantined']);
    expect(kinds(job([failed('a', null)]), [entry('a', { file: null })])).toEqual(['quarantined']);
  });

  test('a test that did not end in a failure needs no entry', () => {
    const retried: TestResult = {
      ...failed('a'),
      kind: 'single',
      reported: 'passed',
    } as TestResult;
    expect(kinds(job([retried]), [])).toEqual([]);
  });

  test('an expired entry covers nothing, from its expiry date on', () => {
    const entries = [entry('a', { expiresAt: '2026-12-23' })];
    expect(kinds(job([failed('a')]), entries, '2026-12-22')).toEqual(['quarantined']);
    expect(kinds(job([failed('a')]), entries, '2026-12-23')).toEqual(['expired']);
  });

  test('an entry for another file covers nothing', () => {
    expect(kinds(job([failed('a', 'src/b.test.ts')]), [entry('a')])).toEqual(['other-file']);
    expect(kinds(job([failed('a', null)]), [entry('a')])).toEqual(['other-file']);
    expect(kinds(job([failed('a')]), [entry('a', { file: null })])).toEqual(['other-file']);
  });

  test('with Jest and no file in the report, no entry applies', () => {
    const jest = job([failed('a', null)], {
      reports: [{ report: 'r.xml', dialect: 'jest', reason: '' }],
    });
    expect(kinds(jest, [entry('a', { file: null })])).toEqual(['jest-no-file']);
  });

  test('an ambiguous id is never covered', () => {
    const ambiguous: TestResult = {
      kind: 'ambiguous',
      id: { suite: 's', classname: 'c', name: 'a' },
      files: ['src/a.test.ts', 'src/b.test.ts'],
      results: [
        { outcome: 'failed', durationMs: 1, failure: { type: '', message: 'boom', body: '' } },
      ],
    };
    expect(kinds(job([ambiguous]), [entry('a')])).toEqual(['ambiguous']);
  });

  test('two tests that an alias gives one id are not covered', () => {
    const found = matchFailures(job([failed('a'), failed('old')]), [entry('a')], {
      today: '2026-12-23',
      aliases: [{ from: ['s', 'c', 'old'], to: ['s', 'c', 'a'] }],
    });
    expect(found.map((f) => f.match.kind)).toEqual(['ambiguous', 'ambiguous']);
  });

  test('an alias applies to the entry and to the report', () => {
    const found = matchFailures(job([failed('new')]), [entry('old')], {
      today: '2026-12-23',
      aliases: [{ from: ['s', 'c', 'old'], to: ['s', 'c', 'new'] }],
    });
    expect(found).toEqual([
      expect.objectContaining({ id: keyOf({ suite: 's', classname: 'c', name: 'new' }) }),
    ]);
    expect(found[0]?.match.kind).toBe('quarantined');
  });
});

test('the code for failed tests is the one of every runner in the reports', () => {
  expect(testsFailed(1, ['vitest', 'pytest'])).toBe(true);
  expect(testsFailed(100, ['nextest'])).toBe(true);
  expect(testsFailed(1, ['nextest'])).toBe(false);
  expect(testsFailed(100, ['nextest', 'vitest'])).toBe(false);
  expect(testsFailed(2, ['pytest'])).toBe(false);
  expect(testsFailed(1, [])).toBe(true);
});

test('what is written is read back, and in one order whatever order it came in', async () => {
  const text = fc.string({ unit: 'binary' });
  const some = fc.uniqueArray(
    fc.record({
      id: fc.tuple(text, text, text),
      file: fc.option(fc.string({ minLength: 1 })),
      reason: text.filter((t) => t.trim() !== ''),
      owner: text.filter((t) => t.trim() !== ''),
      addedAt: fc.constant('2026-01-01'),
      expiresAt: fc.constant('2999-01-01'),
    }),
    { selector: (e) => JSON.stringify([e.id, e.file]) },
  );
  await fc.assert(
    fc.property(some, (entries) => {
      const written = formatQuarantine(entries);
      expect(formatQuarantine([...entries].reverse())).toBe(written);
      expect(formatQuarantine(parseQuarantine(written))).toBe(written);
      expect(parseQuarantine(written)).toHaveLength(entries.length);
    }),
  );
});
