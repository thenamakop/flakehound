import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import { analyze } from '../analyze/analyze.js';
import type { Impact } from '../analyze/impact.js';
import { mergeHistories, recordOnly } from '../history/merge.js';
import { madeRecord } from '../history/testing.js';
import { keyOf } from '../ingest/normalize.js';
import { type Shown, shortId } from './content.js';
import { codeSpan, cutText, forTerminal } from './escape.js';
import { renderMarkdown } from './markdown.js';
import type { Report } from './model.js';
import { renderTerminal } from './terminal.js';

// The 24 names of the design check (9.3).
const NAMES = [
  'plain name',
  '`starts with a backtick',
  'ends with a backtick`',
  '`parse` rejects <b>x</b> **bold**',
  '``` three first',
  'a ` b `` c ``` d',
  '`',
  ' space at both ends ',
  '@octocat please look',
  'see #1 and GH-1',
  '![x](https://example.com/x.png)',
  '[x](https://example.com)',
  'https://example.com',
  '<img src=x onerror=alert(1)>',
  '</code></td><h1>x</h1>',
  '# heading',
  'a | b',
  '| starts and ends |',
  'a\\|b',
  'a\\\\|b',
  'ends with a backslash\\',
  '&#95; &lt;b&gt;',
  'secret_with_underscores_1234',
  '~~~ *a* _b_',
];

const id = (name: string) => keyOf({ suite: 's', classname: 'c', name });

/** A report in which each of these tests failed in the current run. */
function failing(names: string[], message = 'boom'): Shown {
  const list = names.map(id).sort();
  const { record } = madeRecord(
    1,
    {},
    list.map((_, test) => ({
      test,
      kind: 'attempts' as const,
      // Each failure is its own, so that no group takes over the messages.
      attempts: [
        {
          outcome: 'failed' as const,
          fingerprint: test.toString(16).padStart(16, '0'),
          durationMs: 1,
        },
      ],
      reported: 'failed' as const,
    })),
    list,
  );
  const history = {
    kind: 'full' as const,
    generation: 1,
    jobKey: record.key.jobKey,
    cutoff: null,
    oldRuns: 0,
    old: new Map(),
    lists: new Map(),
    records: [],
  };
  return {
    report: analyze(history, { current: [{ record, list }] }),
    messages: new Map(list.map((test) => [test, message])),
  };
}

/** The Markdown outside code blocks and code spans: the only part that can be live. */
const live = (markdown: string) =>
  markdown.replace(/^(`{3,})text\n.*?\n\1$/gms, '').replace(/(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)/g, '');

describe('no name or message becomes active content', () => {
  const shown = failing(NAMES, '@octocat ```` ```` <img src=x> ::error::no\nsecret_value here');
  const text = renderMarkdown(shown);

  test('each of the 24 names is one code span that holds it whole', () => {
    for (const name of NAMES) {
      const full = `s > c > ${name}`;
      expect(text).toContain(codeSpan(full));
      expect(text).toContain(full);
    }
  });

  test('nothing from a report is left outside code', () => {
    expect(live(text)).not.toMatch(/@|<|#\d|!\[|\]\(|https?:/);
  });

  test('a message stays inside a block that it cannot close', () => {
    expect(text).toContain('`````text\n@octocat ```` ````');
  });

  test('no numeric character codes, so a secret stays findable', () => {
    const fences = renderMarkdown(failing(['secret_value'], 'x secret_value'));
    expect(fences.match(/secret_value/g)?.length).toBeGreaterThan(1);
    expect(fences).not.toMatch(/&#/);
  });

  test('a comment holds no message', () => {
    const comment = renderMarkdown(shown, 'comment');
    expect(comment).not.toContain('octocat ````');
    expect(comment).not.toContain('secret_value');
  });
});

describe('characters that hide or reorder text are visible', () => {
  const name = 'a\u202eb\u200bc\u001b[31m\nd\u2028';

  test('in a terminal', () => {
    expect(forTerminal(name)).toBe('a<U+202E>b<U+200B>c\\x1B[31m\\nd<U+2028>');
    const output = renderTerminal(failing([name]));
    for (const hidden of ['\u202e', '\u200b', '\u001b', '\u2028']) {
      expect(output).not.toContain(hidden);
    }
  });

  test('in Markdown', () => {
    expect(codeSpan(name)).toBe('` a<U+202E>b<U+200B>c<U+001B>[31m d<U+2028> `');
  });

  test('no line of a terminal report starts with text from the report', () => {
    const output = renderTerminal(failing(['x'], '::error::fake\n::add-mask::y'));
    expect(output.split('\n').filter((line) => line.trimStart().startsWith('::'))).toEqual([]);
  });
});

describe('the size limits of design 9.3', () => {
  test('text is cut only at a line break or a space', () => {
    expect(cutText('one two three', 9)).toEqual({ text: 'one two', cut: true });
    expect(cutText('one\ntwo three', 9)).toEqual({ text: 'one', cut: true });
    expect(cutText('secretsecret', 9)).toEqual({ text: '', cut: true });
    expect(cutText('one', 9)).toEqual({ text: 'one', cut: false });
  });

  test('one message: 2,000 characters, with a marker', () => {
    const text = renderMarkdown(failing(['x'], 'word '.repeat(1000)));
    expect(text).toContain('(truncated)');
    expect(text.length).toBeLessThan(3000);
    const solid = renderMarkdown(failing(['x'], 'y'.repeat(3000)));
    expect(solid).toContain('(message left out: too long to cut safely)');
    expect(solid).not.toContain('yyyy');
  });

  test('one name: 1,000 characters in a summary and 200 in a comment, with the short id', () => {
    const name = 'word '.repeat(150);
    const shown = failing([name]);
    expect(renderMarkdown(shown)).toContain(name.trim());
    const comment = renderMarkdown(shown, 'comment');
    expect(comment).not.toContain(name.trim());
    expect(comment).toContain(`(${shortId(id(name))})`);
  });

  const many = Array.from({ length: 2000 }, (_, i) => `test number ${i} ${'x '.repeat(200)}`);

  test('a job summary: 1,000,000 bytes, messages left out first', () => {
    const shown = failing(many.slice(0, 700), 'word '.repeat(300));
    const text = renderMarkdown(shown);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(1_000_000);
    expect(text).toContain('messages were left out');
    expect(text).not.toMatch(/and \d+ more/);
  });

  test('a comment: 60,000 characters, the rest counted', () => {
    const text = renderMarkdown(failing(many), 'comment');
    expect(text.length).toBeLessThanOrEqual(60_000);
    expect(text).toMatch(/and [\d,]+ more\n$/);
  });

  test('several reports share one heading, one limit and one count of what was left out', () => {
    const both = [failing(['first']), failing(['second'])];
    const text = renderMarkdown(both, 'summary', ['history: 1 of 15 MB, 2 runs']);
    expect(text.match(/^## flakeverdict$/gm)).toHaveLength(1);
    expect(text).toContain('## flakeverdict\n\nhistory: 1 of 15 MB, 2 runs  \n\n');
    expect(text.indexOf('first')).toBeLessThan(text.indexOf('second'));
    const long = renderMarkdown([failing(many.slice(0, 1000)), failing(many)], 'comment');
    expect(long.length).toBeLessThanOrEqual(60_000);
    expect(long.match(/and [\d,]+ more/g)).toHaveLength(1);
  });
});

test('any text stays inside its code span, and a cut text is a prefix that fits', async () => {
  const text = fc.string({
    unit: fc.constantFrom('a', ' ', '`', '|', '\n', '\r', '\u202e', '\u001b'),
  });
  await fc.assert(
    fc.property(text, fc.nat(40), (raw, max) => {
      const span = codeSpan(raw);
      const fence = /^`+/.exec(span)?.[0] ?? '';
      const inside = span.slice(fence.length, -fence.length);
      expect((inside.match(/`+/g) ?? []).every((run) => run.length < fence.length)).toBe(true);
      for (const gone of ['\n', '\r', '\u202e', '\u001b']) expect(span).not.toContain(gone);
      const cut = cutText(raw, max);
      expect(cut.text.length).toBeLessThanOrEqual(max);
      expect(raw.startsWith(cut.text)).toBe(true);
    }),
  );
});

test('a character that is not drawn is marked, so that two names can not look alike', () => {
  for (const [char, code] of [
    ['\ufe0f', 'FE0F'],
    ['\u{e0100}', 'E0100'],
    ['\u180b', '180B'],
    ['\u17b4', '17B4'],
    ['\u2800', '2800'],
    ['\u034f', '034F'],
  ] as const) {
    expect(forTerminal(`a${char}`)).toBe(`a<U+${code}>`);
    expect(codeSpan(`a${char}`)).toBe(`\` a<U+${code}> \``);
  }
});

/** A history in which `t` failed and then passed on one commit, and two other tests only passed. */
function flaky(): Report {
  const list = [id('a'), id('b'), id('t')].sort();
  const commit = { sha: 'a'.repeat(40), from: 'checkout' as const };
  const attempt = { outcome: 'failed' as const, fingerprint: 'f', durationMs: 1 };
  const failed = {
    test: list.indexOf(id('t')),
    kind: 'attempts' as const,
    attempts: [attempt],
    reported: 'failed' as const,
  };
  return analyze(
    mergeHistories([
      recordOnly(madeRecord(1, { commit }, [failed], list), 1),
      recordOnly(madeRecord(2, { commit }, [], list), 1),
    ]),
  );
}

/** That report, with what its test costs set by hand. */
function costing(impact: Partial<Impact>): Shown {
  const report = flaky();
  const full: Impact = {
    minutesPerWeek: 1,
    lostRuns: 1,
    absorbed: 0,
    notes: [],
    environments: [report.jobKey.environment],
    ...impact,
  };
  const tests = report.tests.map((t) => ({ ...t, impact: full }));
  return { report: { ...report, tests } };
}

describe('a cost that rounds to nothing', () => {
  test.each([0, 0.04])('%s minutes are under 0.1', (minutesPerWeek) => {
    const text = renderMarkdown(costing({ minutesPerWeek }));
    expect(text).toContain('under 0.1 min per week (1 lost run)');
    expect(text).not.toContain('about 0 min');
  });

  test('0.06 minutes are about 0.1', () => {
    const text = renderMarkdown(costing({ minutesPerWeek: 0.06 }));
    expect(text).toContain('about 0.1 min per week');
  });

  test('a cluster too', () => {
    const report = flaky();
    const cluster = { id: 'c', tests: [id('a'), id('b')], cohesion: 1, runs: 3 };
    const clusters = [{ ...cluster, minutesPerWeek: 0.01 }] as Report['clusters'];
    const text = renderMarkdown({ report: { ...report, clusters } });
    expect(text).toContain('3 runs, under 0.1 min per week');
  });
});

describe('lost runs that were added up over environments', () => {
  const added = ', added up over all environments';

  test('say so', () => {
    const report = flaky();
    const environments = [report.jobKey.environment, 'another'];
    const text = renderMarkdown(costing({ lostRuns: 2, environments }));
    expect(text).toContain(`about 1 min per week (2 lost runs)${added}`);
  });

  test('and where the only one is another environment', () => {
    expect(renderMarkdown(costing({ environments: ['another'] }))).toContain(added);
  });

  test('not where this environment is the only one', () => {
    expect(renderMarkdown(costing({}))).not.toContain(added);
  });
});

test('the tests without a failure can not be read as all the tests', () => {
  const report = flaky();
  expect(renderMarkdown({ report })).toContain(
    'in history: 2 tests with no failures seen; 0 of them with enough runs to call stable',
  );
  const counts = { ...report.counts, noFailureSeen: 9_900, noFailureSeenStable: 9_900 };
  expect(renderMarkdown({ report: { ...report, counts } })).toContain(
    '9,900 tests with no failures seen; 9,900 of them',
  );
});

test.each([
  [0, '### Failures from earlier attempts or retries of this run'],
  [1, '### Failures in this run'],
])('where these reports have %s failed, the failures are headed accordingly', (failed, title) => {
  const shown = { ...failing(['t']), run: { tests: 1, failed, skipped: 0 } };
  expect(renderMarkdown(shown)).toContain(title);
});
