import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { analyze } from '../analyze/analyze.js';
import type { History } from '../history/format.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import type { Row, StoredAttempt } from '../history/record.js';
import { madeRecord } from '../history/testing.js';
import { keyOf } from '../ingest/normalize.js';
import type { Shown } from './content.js';
import { BANNER, renderHtml } from './html.js';
import { PAGE_SCRIPT } from './page.generated.js';
import type { PageData } from './page.js';

const HOSTILE = [
  '</script><script>alert(1)</script>',
  '<!-- <script>',
  '__proto__',
  '<img src=x onerror=alert(1)>',
  'line\u2028and\u2029separators',
  'lone \ud800 surrogate',
  'right\u202eto left',
  '"quotes" & \'more\'',
];

const failed: StoredAttempt = { outcome: 'failed', fingerprint: 'f', durationMs: 1000 };
const passed: StoredAttempt = { outcome: 'passed', fingerprint: null, durationMs: 1000 };

/** A history in which every test failed and passed on one commit, so each has a row. */
function flaky(names: readonly string[], environment = 'linux'): History {
  const id = (name: string) => keyOf({ suite: 's', classname: 'c', name });
  // Passing tests beside them, or so many failures in one record would be a mass failure.
  const others = Array.from({ length: names.length * 5 }, (_, i) => `passing ${i}`);
  const list = [...names, ...others].map(id).sort();
  const failing = new Set(names.map(id));
  const rows = list.flatMap((key, test): Row[] =>
    failing.has(key)
      ? [{ test, kind: 'attempts', attempts: [failed, passed], reported: 'passed' }]
      : [],
  );
  const one = madeRecord(0, {}, rows, list);
  const jobKey = { ...one.record.key.jobKey, environment };
  const record = { ...one.record, key: { ...one.record.key, jobKey } };
  return mergeHistories([recordOnly({ ...one, record }, 1)]);
}

const shownOf = (history: History): Shown => ({ report: analyze(history) });

const dataOf = (html: string): PageData =>
  JSON.parse(/<script type="application\/json" id="data">(.*)<\/script>\n/.exec(html)?.[1] ?? '');

describe('hostile names', () => {
  const html = renderHtml(shownOf(flaky(HOSTILE)));

  test('arrive as text, with hidden characters marked', () => {
    const names = dataOf(html).parts[0]?.tests.map((t) => t.name);
    expect(names).toContain('s > c > </script><script>alert(1)</script>');
    expect(names).toContain('s > c > __proto__');
    expect(names).toContain('s > c > lone <U+D800> surrogate');
    expect(names).toContain('s > c > right<U+202E>to left');
    expect(names).toHaveLength(HOSTILE.length);
  });

  test('cannot end the data block or start anything', () => {
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(html).not.toContain('<img');
    expect(html).not.toContain('\u2028');
  });
});

test('the policy allows only the page’s own script and style, and nothing from a network', () => {
  const html = renderHtml(shownOf(flaky(['a'])));
  const hash = (text: string) => createHash('sha256').update(text).digest('base64');
  const script = /<script>([\s\S]*)<\/script>\n<\/body>/.exec(html)?.[1] as string;
  const style = /<style>([\s\S]*)<\/style>/.exec(html)?.[1] as string;
  expect(script).toBe(PAGE_SCRIPT);
  expect(html).toContain(`default-src 'none'; script-src 'sha256-${hash(script)}'`);
  expect(html).toContain(`style-src 'sha256-${hash(style)}'`);
  expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<style>'));
  expect(html).not.toMatch(/ style=| src=|https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
});

test('without the script there are counts and no outside text', () => {
  const html = renderHtml(shownOf(flaky(['secret name'])));
  const plain = /<noscript>([\s\S]*?)<\/noscript>/.exec(html)?.[1] as string;
  expect(plain).toContain('1 flaky');
  expect(plain).not.toContain('secret');
});

test('a history without records says what is missing', () => {
  const empty = { ...flaky(['a']), records: [], lists: new Map<string, string[]>() };
  const part = dataOf(renderHtml(shownOf(empty))).parts[0];
  expect(part?.tests).toEqual([]);
  expect(part?.empty).toContain('No history yet');
});

describe('several environments', () => {
  test.each([1, 2, 24])('%i: one part and one run axis each', (count) => {
    const all = Array.from({ length: count }, (_, i) => shownOf(flaky(['a', 'b'], `env ${i}`)));
    const data = dataOf(renderHtml(all, {}, ['a note']));
    expect(data.parts.map((p) => p.title)).toEqual(all.map((_, i) => `env ${i}`));
    for (const part of data.parts) expect(part.runs).toHaveLength(1);
    expect(data.parts[0]?.answer?.lead).toEqual([{ text: '2 flaky', status: 'flaky' }]);
    expect(data.notes).toEqual(['a note']);
  });
});

describe('messages', () => {
  const withMessage = (text: string): Shown => ({
    ...shownOf(flaky(['a'])),
    problems: [{ suite: 'setup', name: 'it said: password=hunter2', message: text }],
  });

  test('are cut at 2,000 characters, with a marker and the banner', () => {
    const data = dataOf(renderHtml(withMessage('word '.repeat(1000))));
    const [item] = data.parts[0]?.sections[0]?.items ?? [];
    expect(item?.message?.length).toBeLessThanOrEqual(2000);
    expect(item?.note).toBe('(truncated)');
    expect(data.banner).toBe(BANNER);
  });

  test('are left out on request, also from a name that may hold one', () => {
    const html = renderHtml(withMessage('boom hunter2'), { messages: false });
    expect(html).not.toContain('hunter2');
    expect(dataOf(html).banner).toBeNull();
  });

  test('a name of a problem alone still gets the banner', () => {
    expect(dataOf(renderHtml(withMessage(''))).banner).toBe(BANNER);
  });
});

test('the file stays under 2 MB, and says what it left out', () => {
  const problems = Array.from({ length: 900 }, (_, i) => ({
    suite: 'setup',
    name: `problem ${i}`,
    message: 'x '.repeat(990),
  }));
  const names = Array.from({ length: 6000 }, (_, i) => `test number ${i} ${'y'.repeat(100)}`);
  const all = [{ ...shownOf(flaky(names, 'one')), problems }, shownOf(flaky(['z'], 'two'))];
  const html = renderHtml(all);
  expect(Buffer.byteLength(html)).toBeLessThanOrEqual(2_000_000);
  const data = dataOf(html);
  expect(data.notes.join()).toMatch(/messages of \d+ failures left out/);
  const [first, second] = data.parts;
  expect(first?.omitted).toBeGreaterThan(0);
  expect(first?.tests.length).toBeGreaterThan(0);
  // The later report loses its rows first.
  expect(second?.tests).toEqual([]);
  expect(second?.omitted).toBe(1);
});

test('quarantine entries are listed once, by what needs somebody first', () => {
  const entry = (name: string, expiresAt: string) => ({
    id: ['s', 'c', name] as [string, string, string],
    file: null,
    reason: 'why',
    owner: 'who',
    addedAt: '2026-01-01',
    expiresAt,
  });
  const entries = [
    entry('later', '2027-06-01'),
    entry('soon', '2027-01-03'),
    entry('gone', '2026-12-01'),
  ];
  const quarantine = { entries, today: '2026-12-24' };
  const one = { ...shownOf(flaky(['a'])), quarantine };
  const parts = dataOf(renderHtml([one, one])).parts;
  const listed = parts.map((p) => p.sections.filter((s) => s.title === 'Quarantine'));
  expect(listed.map((l) => l.length)).toEqual([1, 0]);
  expect(listed[0]?.[0]?.items.map((i) => i.text)).toEqual([
    's > c > gone: expired on 2026-12-01',
    's > c > soon: about to expire on 2027-01-03',
    's > c > later: active until 2027-06-01',
  ]);
});

describe('what a history file can put into the run axis', () => {
  const shown = (change: (report: Shown['report']) => Shown['report']): Shown => {
    const { report } = shownOf(flaky(['a']));
    return { report: change(report) };
  };
  const run = (runId: string) => ({ runId, runAttempt: 1, startedAt: 'x', commit: runId });

  test('is marked and cut like any other text', () => {
    const html = renderHtml(
      shown((r) => ({
        ...r,
        jobKey: { ...r.jobKey, environment: 'e'.repeat(3_000_000) },
        runs: [run(`\u202e${'9'.repeat(5000)}`)],
      })),
    );
    expect(Buffer.byteLength(html)).toBeLessThanOrEqual(2_000_000);
    const [part] = dataOf(html).parts;
    expect(part?.runs[0]?.runId).toBe(`<U+202E>${'9'.repeat(32)}`);
    expect(part?.runs[0]?.commit).toBe('<U+202E>9999');
    expect(part?.title.length).toBeLessThan(1100);
  });

  test('keeps the newest 1,000 runs, and says so', () => {
    const many = shown((r) => ({
      ...r,
      runs: Array.from({ length: 1200 }, (_, i) => run(String(i))),
      tests: r.tests.map((t) => ({ ...t, timeline: `${'f'.repeat(200)}${'p'.repeat(1000)}` })),
    }));
    const [part] = dataOf(renderHtml(many)).parts;
    expect(part?.runs).toHaveLength(1000);
    expect(part?.runs[0]?.runId).toBe('200');
    expect(part?.tests[0]?.timeline).toBe('p'.repeat(1000));
    expect(part?.head).toContain('200 older runs are not drawn');
  });
});

describe('the count lines', () => {
  const lines = (
    byStatus: Partial<Shown['report']['counts']['byStatus']>,
    records = 199,
    jobKey: Partial<Shown['report']['jobKey']> = {},
  ) => {
    const { report } = shownOf(flaky(['a']));
    const none = { broken: 0, stable: 0, flaky: 0, suspect: 0, 'insufficient data': 0 };
    const all = { ...none, ...byStatus };
    const [part] = dataOf(
      renderHtml({
        report: {
          ...report,
          jobKey: { ...report.jobKey, ...jobKey },
          window: { ...report.window, records, runs: records },
          counts: {
            ...report.counts,
            tests: Object.values(all).reduce((a, b) => a + b, 0),
            byStatus: all,
          },
          runs: ['2026-11-24', '2026-12-23'].slice(0, records).map((day) => ({
            runId: day,
            runAttempt: 1,
            startedAt: `${day}T10:00:00Z`,
            commit: null,
          })),
        },
      }),
    ).parts;
    return part as PageData['parts'][number];
  };

  test('name broken, flaky and suspect first, and the rest after them', () => {
    const { answer } = lines({
      broken: 1,
      flaky: 39,
      suspect: 2,
      'insufficient data': 600,
    });
    expect(answer?.lead).toEqual([
      { text: '1 broken', status: 'broken' },
      { text: '39 flaky', status: 'flaky' },
      { text: '2 suspect', status: 'suspect' },
    ]);
    expect(answer?.rest).toBe('600 tests without enough runs yet, 642 tests in all');
  });

  test('leave out a status that no test has', () => {
    const { answer } = lines({ flaky: 1 });
    expect(answer?.lead).toEqual([{ text: '1 flaky', status: 'flaky' }]);
    expect(answer?.rest).toBe('1 test in all');
  });

  test('say in words that there is none of the three', () => {
    expect(lines({ stable: 3 }).answer?.lead).toEqual([
      { text: 'no broken, flaky or suspect tests in 199 runs', status: '' },
    ]);
  });

  test('are not there without history', () => {
    const part = lines({ 'insufficient data': 3 }, 0);
    expect(part.answer).toBeNull();
    expect(part.about).toContain('no history yet');
  });

  test('stand over what the page is about', () => {
    const jobKey = { workflow: '.github/workflows/ci.yml', job: 'test', environment: 'linux' };
    expect(lines({}, 199, jobKey).about).toBe(
      'workflow .github/workflows/ci.yml, job test, environment linux, 199 runs, 2026-11-24 to 2026-12-23',
    );
    expect(lines({}, 1, { ...jobKey, workflow: null, job: null }).about).toBe(
      'environment linux, 1 run, 2026-11-24',
    );
  });
});

test('a long list of failures says how many the button opens', () => {
  const { report } = shownOf(flaky(['a']));
  const failures = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: keyOf({ suite: 's', classname: 'c', name: `t${i}` }),
      verdict: 'new' as const,
      text: 'new failure',
      facts: [],
    }));
  const section = (n: number) =>
    dataOf(renderHtml({ report: { ...report, failures: failures(n) } })).parts[0]?.sections[0];
  expect(section(61)).toMatchObject({ fold: 10, more: 'Show all 61 failures' });
  expect(section(61)?.items).toHaveLength(61);
  expect(section(10)?.more).toBeUndefined();
  // The number is of the items that the size limit left in.
  const big = section(30_000);
  expect(big?.more).toBe(`Show all ${big?.items.length.toLocaleString('en-US')} failures`);
});

test('the history counts stay out of the page, where the count lines say them', () => {
  const [part] = dataOf(renderHtml(shownOf(flaky(['a'])))).parts;
  expect(part?.head.join()).not.toContain('in history');
});

test('a matrix of many jobs with long histories stays under the file limit', () => {
  const one = shownOf(flaky(['a']));
  const run = one.report.runs[0] as Shown['report']['runs'][number];
  const runs = Array.from({ length: 200 }, (_, i) => ({ ...run, runId: `100000000${i}` }));
  const all = Array.from({ length: 256 }, () => ({ report: { ...one.report, runs } }));
  expect(Buffer.byteLength(renderHtml(all))).toBeLessThanOrEqual(2_000_000);
});

test('a closing note stands apart from the notes about this run', () => {
  const data = dataOf(renderHtml(shownOf(flaky(['a'])), { closing: ['size'] }, ['this run']));
  expect(data.notes).toEqual(['this run']);
  expect(data.closing).toEqual(['size']);
});
