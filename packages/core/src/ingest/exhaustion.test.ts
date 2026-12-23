// Inputs that once crashed the reader, or made its time or memory grow out of proportion.
import { describe, expect, test } from 'vitest';
import type { ParsedJob } from './model.js';
import { parseJUnit } from './parse.js';
import { bytes, find, outcomes, parse, report, suite } from './testing.js';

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

// Every run of parts of every name could be a block title, so only short runs are looked up.
test('Vitest names with many levels do not take quadratic time', async () => {
  const deep = `${'a > '.repeat(240)}end`;
  const cases = Array.from(
    { length: 2_000 },
    (_, i) => `<testcase classname="a.ts" name="${deep} ${i}"/>`,
  );
  const failed = '<testcase classname="a.ts" name="a"><failure message="x"/></testcase>';
  const job = await parse(
    `<testsuites name="vitest tests">${suite(`${cases.join('')}${failed}`)}</testsuites>`,
  );
  expect(job.problems).toHaveLength(1);
}, 3_000);

// Merging by copying took 4.5 s for this and appending takes 0.4 s. The limit is between them.
test('one id in 40,000 reports is one ambiguous result', async () => {
  const sources = Array.from({ length: 40_000 }, (_, i) =>
    report(`${i}.xml`, suite('<testcase name="t" file="a.ts"/>')),
  );
  const job = await parseJUnit(sources);
  expect(job.tests).toMatchObject([{ kind: 'ambiguous', files: ['a.ts'] }]);
  expect(outcomes(find(job, 't'))).toHaveLength(40_000);
}, 3_000);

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

describe('result elements', () => {
  const errors = (n: number, name = 't') =>
    `<testcase name="${name}">${'<error/>'.repeat(n)}</testcase>`;

  test('a test case may have 1,000, not more', async () => {
    expect(messages(await parse(suite(errors(1000))))).toEqual([]);
    expect(messages(await parse(suite(errors(1001))))).toEqual([
      expect.stringMatching(/a test case has more than 1,000 results$/),
    ]);
  });

  test('each one after the first counts as a test', async () => {
    const job = await parse(suite(errors(2, 'a') + errors(2, 'b')), { limits: { maxTests: 3 } });
    expect(messages(job)).toEqual([expect.stringMatching(/has more than 3 tests/)]);
  });
});

test('a rejected report takes nothing from the failure text of the job', async () => {
  const long = 'x'.repeat(70_000);
  const job = await parseJUnit(
    [
      report('broken.xml', `<testsuite>${failing(long, 'a')}${failing(long, 'b')}`),
      report('good.xml', suite(failing(long, 'c'))),
    ],
    { limits: { maxTotalTextLength: 100_000 } },
  );
  expect(job.rejected).toHaveLength(1);
  expect(bodyOf(job, 'c')).toHaveLength(65_536);
});

describe('a limit holds wherever the reader cuts the text into pieces', () => {
  const limits = { limits: { maxAttributeLength: 100 } };

  test.each([
    ['an element name', `<${'n'.repeat(60_000)}/>`],
    ['an attribute name', `<a ${'n'.repeat(200)}=""/>`],
  ])('%s', async (_case, element) => {
    const job = await parse(suite(element), limits);
    expect(messages(job)).toEqual([expect.stringMatching(/a name is longer than 100 characters$/)]);
  });

  test('an entity reference', async () => {
    const job = await parse(suite(failing(`&#${'0'.repeat(3000)}65;`)));
    expect(messages(job)).toEqual([expect.stringMatching(/an entity reference is longer than/)]);
  });

  test('the name of a processing instruction', async () => {
    const job = await parse(`<a><?${'t'.repeat(3 * MB)} ?></a>`);
    expect(messages(job)).toEqual([expect.stringMatching(/a name is longer than/)]);
  });

  test('a version that stops being one far into the XML declaration', async () => {
    const version = `1.${'0'.repeat(1.5 * MB)} <not a version>${'0'.repeat(MB)}`;
    const job = await parse(`<?xml version="${version}"?><a/>`);
    expect(job.rejected).toHaveLength(1);
  });
});

test('every failed Vitest hook under one name is kept, and so is a test that passed', async () => {
  const testcase = (name: string, inner = '') =>
    `<testcase classname="f" name="${name}">${inner}</testcase>`;
  const job = await parse(
    suite(
      testcase('setup &gt; never runs', '<skipped/>') +
        testcase('setup') +
        // Vitest writes hook entries after every test of the file.
        testcase('setup', '<failure message="one"/>') +
        testcase('setup', '<failure message="two"/>'),
    ),
    { dialect: 'vitest' },
  );
  expect(job.problems.map((p) => p.failure.message)).toEqual(['one', 'two']);
  expect(find(job, 'setup').kind).toBe('single');
});

describe('just below and just above', () => {
  // `#`, the zeros and `65` are the reference.
  const entity = (length: number) => suite(failing(`&#${'0'.repeat(length - 3)}65;`));

  test('an entity reference may have 1,000 characters, not more', async () => {
    const job = await parse(entity(1000));
    expect(bodyOf(job)).toBe('A');
    expect(messages(await parse(entity(1001)))).toEqual([
      expect.stringMatching(/an entity reference is longer than 1,000 characters/),
    ]);
  });

  test.each([
    ['an element name', (name: string) => `<${name}/>`],
    ['an attribute name', (name: string) => `<a ${name}=""/>`],
    ['a processing instruction name', (name: string) => `<?${name} ?>`],
  ])('%s may be as long as an attribute, not longer', async (_case, element) => {
    const limits = { limits: { maxAttributeLength: 100 } };
    expect(messages(await parse(suite(element('n'.repeat(100))), limits))).toEqual([]);
    expect(messages(await parse(suite(element('n'.repeat(101))), limits))).toHaveLength(1);
  });
});
