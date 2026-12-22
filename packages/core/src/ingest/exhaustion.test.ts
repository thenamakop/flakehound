// Inputs that once crashed the reader, or made its time or memory grow out of proportion.
import { describe, expect, test } from 'vitest';
import type { ParsedJob } from './model.js';
import { parseJUnit } from './parse.js';
import { bytes, find, parse, report, suite } from './testing.js';

const messages = (job: ParsedJob) => job.rejected.map((e) => e.message);
const MB = 2 ** 20;

const bodyOf = (job: ParsedJob, name = 't'): string => {
  const t = find(job, name);
  const [first] = t.kind === 'single' ? t.attempts : t.results;
  if (first?.outcome !== 'failed') throw new Error('expected a failure');
  return first.failure.body;
};

const failing = (body: string, name = 't') =>
  `<testcase name="${name}"><failure>${body}</failure></testcase>`;

describe('many entries', () => {
  test('200,000 entries outside a test case are read, not a stack overflow', async () => {
    const job = await parse(suite('<error/>'.repeat(200_000)));
    expect(job.problems).toHaveLength(200_000);
  }, 30_000);

  test('200,000 warnings are read, not a stack overflow', async () => {
    const odd = Array.from(
      { length: 200_000 },
      (_, i) => `<testcase name="t${i}"><rerunFailure/></testcase>`,
    );
    const job = await parse(suite(odd.join('')));
    expect(job.warnings).toHaveLength(200_000);
  }, 60_000);

  test('entries outside a test case count as tests', async () => {
    const job = await parse(suite('<error/>'.repeat(4)), { limits: { maxTests: 3 } });
    expect(job.problems).toEqual([]);
    expect(messages(job)).toEqual([expect.stringMatching(/has more than 3 tests/)]);
  });
});

describe('long names are handled once, not once for every test', () => {
  const long = '\u00e9 '.repeat(MB / 2 - 1); // costs real work to normalize

  test('a 1 MB suite name above 2,000 tests', async () => {
    const cases = Array.from({ length: 2000 }, (_, i) => `<testcase name="t${i}"/>`);
    const job = await parse(suite(cases.join(''), long));
    expect(job.tests).toHaveLength(2000);
    expect(job.tests[0]?.id.suite).toHaveLength(1000);
  }, 20_000);

  test('2,000 entries outside a test case below 1 MB suite names', async () => {
    const job = await parse(
      `<testsuite name="${long}"><testsuite name="${long}">${'<error/>'.repeat(2000)}</testsuite></testsuite>`,
    );
    expect(job.problems).toHaveLength(2000);
    expect(job.problems[0]?.suite.length).toBeLessThanOrEqual(1000);
    expect(job.problems[0]?.name.length).toBeLessThanOrEqual(1000);
  }, 20_000);

  test('thousands of combining marks do not take quadratic time, and are kept', async () => {
    const marks = '\u0316\u0301'.repeat(200_000);
    const job = await parse(suite(`<testcase name="a${marks}"/>`));
    expect(job.tests[0]?.id.name).toHaveLength(1000);
    expect(job.tests[0]?.id.name.startsWith('a\u0316\u0301')).toBe(true);
  }, 5_000);
});

describe('what the parser holds while it reads', () => {
  test('elements may have 1,000 attributes, not more', async () => {
    const element = (count: number) =>
      `<testsuite ${Array.from({ length: count }, (_, i) => `a${i}=""`).join(' ')}/>`;
    expect(messages(await parse(element(1000)))).toEqual([]);
    expect(messages(await parse(element(1001)))).toEqual([
      expect.stringMatching(/an element has more than 1,000 attributes$/),
    ]);
  });

  test.each([
    ['attributes', `<testsuite ${Array.from({ length: 30_000 }, (_, i) => `a${i}=""`).join(' ')}`],
    ['a name', `<${'n'.repeat(3 * MB)}`],
    ['an entity reference', `<a>&${'e'.repeat(MB)}`],
  ])('%s without an end is rejected before the rest is read', async (_case, start) => {
    let later = false;
    const data = (function* () {
      yield bytes(start);
      later = true;
      yield bytes('></a>');
    })();
    const job = await parseJUnit([{ name: 'report.xml', data }]);
    expect(messages(job)).toEqual([expect.stringMatching(/more than|longer than/)]);
    expect(later).toBe(false);
  });

  test.each([
    ['a CDATA section', (text: string) => `<system-out><![CDATA[${text}]]></system-out>`],
    ['a comment', (text: string) => `<!--${text}-->`],
    ['a processing instruction', (text: string) => `<?p ${text}?>`],
  ])(
    '%s of any length is read',
    async (_case, wrap) => {
      const job = await parse(suite(`${wrap(']\n'.repeat(3 * MB))}<testcase name="t"/>`));
      expect(messages(job)).toEqual([]);
      expect(job.tests).toHaveLength(1);
    },
    30_000,
  );

  test('a very long attribute is still rejected', async () => {
    const job = await parse(`<testsuite name="${'x'.repeat(5 * MB)}"/>`);
    expect(messages(job)).toEqual([expect.stringMatching(/an attribute is longer than/)]);
  });

  test.each([
    ['as CDATA', (text: string) => `<![CDATA[${text}]]>`],
    ['as text', (text: string) => text],
  ])('a very long failure %s keeps its first 64 KB exactly', async (_case, wrap) => {
    const text = Array.from({ length: 400_000 }, (_, i) => `${i}\n`).join('');
    expect(text.length).toBeGreaterThan(2 * MB);
    const job = await parse(suite(failing(wrap(text))));
    expect(bodyOf(job)).toBe(text.slice(0, 65_536).trim());
  });

  test('a cut failure does not end with half a character', async () => {
    const job = await parse(suite(failing(`x${'\u{1f642}'.repeat(40_000)}`)));
    expect(bodyOf(job)).not.toMatch(/\p{Cs}/u);
  });
});

test('after 32 MB of failure text in a job, each further failure keeps 4 KB', async () => {
  const long = 'x'.repeat(70_000);
  const options = { limits: { maxTotalTextLength: 100_000 } };
  const job = await parseJUnit(
    [
      report('one.xml', suite(failing(long, 'a') + failing(long, 'b'))),
      report('two.xml', suite(failing(long, 'c'), 'other')),
    ],
    options,
  );
  expect(['a', 'b', 'c'].map((name) => bodyOf(job, name).length)).toEqual([65_536, 65_536, 4096]);
});
