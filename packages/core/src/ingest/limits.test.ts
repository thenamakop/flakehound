// The report limits of design 9.2 (ticket 04).
import { describe, expect, test } from 'vitest';
import type { Limits, ParsedJob } from './model.js';
import { DEFAULT_LIMITS, parseJUnit } from './parse.js';
import { bytes, find, parse, report, suite } from './testing.js';

const cases = (count: number) =>
  suite(Array.from({ length: count }, (_, i) => `<testcase name="t${i}"/>`).join(''));

const nested = (depth: number) => `${'<a>'.repeat(depth)}${'</a>'.repeat(depth)}`;

const messages = (job: ParsedJob) => job.rejected.map((e) => e.message);

/** A source that records how many of its chunks were asked for. */
function counted(chunks: string[]) {
  const read = { chunks: 0 };
  const data = (async function* () {
    for (const chunk of chunks) {
      read.chunks++;
      yield bytes(chunk);
    }
  })();
  return { read, source: { name: 'report.xml', data } };
}

test('the defaults are the values of design 9.2', () => {
  expect(DEFAULT_LIMITS).toEqual({
    maxFileBytes: 512 * 2 ** 20,
    maxDepth: 100,
    maxAttributeLength: 2 ** 20,
    maxMessageLength: 64 * 2 ** 10,
    maxTests: 1_000_000,
    maxIdLength: 1000,
  });
});

describe('breaking a limit rejects the whole report', () => {
  test('depth of elements: 100 is read, 101 is not', async () => {
    expect(messages(await parse(nested(100)))).toEqual([]);
    expect(messages(await parse(nested(101)))).toEqual([
      expect.stringMatching(/^report\.xml:1:\d+: elements are nested more than 100 deep$/),
    ]);
    expect(messages(await parse(nested(10_000)))).toHaveLength(1);
  });

  test('length of one attribute: 1 MB is read, one character more is not', async () => {
    const attribute = (length: number) => `<testsuite hostname="${'x'.repeat(length)}"/>`;
    expect(messages(await parse(attribute(2 ** 20)))).toEqual([]);
    expect(messages(await parse(attribute(2 ** 20 + 1)))).toEqual([
      expect.stringMatching(/an attribute is longer than 1,048,576 characters$/),
    ]);
    expect(messages(await parse(attribute(10 * 2 ** 20)))).toHaveLength(1);
  });

  test('tests in one job', async () => {
    const limits = { maxTests: 3 };
    expect((await parse(cases(3), { limits })).tests).toHaveLength(3);
    const job = await parse(cases(4), { limits });
    expect(job.tests).toEqual([]);
    expect(messages(job)).toEqual([
      'report.xml has more than 3 tests, so it was rejected; split the job or raise max-tests',
    ]);
  });

  test('tests are counted over all reports of the job', async () => {
    const job = await parseJUnit(
      [report('one.xml', cases(2)), report('two.xml', suite('<testcase name="u"/>'.repeat(2)))],
      { limits: { maxTests: 3 } },
    );
    expect(job.tests).toHaveLength(2);
    expect(messages(job)).toEqual([expect.stringMatching(/^two\.xml has more than 3 tests/)]);
  });

  test('size of one report file', async () => {
    const xml = cases(2);
    const size = bytes(xml).length;
    expect(messages(await parse(xml, { limits: { maxFileBytes: size } }))).toEqual([]);
    expect(messages(await parse(xml, { limits: { maxFileBytes: size - 1 } }))).toEqual([
      `report.xml is larger than ${size - 1} bytes`,
    ]);
  });

  test.each<[string, Partial<Limits>, string]>([
    ['depth', {}, nested(101)],
    ['attribute length', { maxAttributeLength: 10 }, '<testsuite name="0123456789x">'],
    ['tests', { maxTests: 1 }, cases(2)],
    ['file size', { maxFileBytes: 20 }, '<testsuite name="a long enough start">'],
  ])('the rest of the file is not read: %s', async (_limit, limits, start) => {
    const { read, source } = counted([start, '<testcase name="later"/>', '</testsuite>']);
    const job = await parseJUnit([source], { limits });
    expect(job.rejected).toHaveLength(1);
    expect(read.chunks).toBe(1);
  });

  test('text too long for a JavaScript string is a rejected report, not a crash', async () => {
    const megabyte = bytes('x'.repeat(2 ** 20));
    const data = (async function* () {
      yield bytes('<testsuite><![CDATA[');
      for (let i = 0; i < 520; i++) yield megabyte;
      yield bytes(']]></testsuite>');
    })();
    const job = await parseJUnit([{ name: 'report.xml', data }], {
      limits: { maxFileBytes: 2 ** 30 },
    });
    expect(messages(job)).toEqual([expect.stringMatching(/^report\.xml:\d+:\d+: .*string/i)]);
  }, 60_000);
});

describe('long text is cut', () => {
  const failure = async (attributes: string, body: string) => {
    const job = await parse(
      suite(`<testcase name="t"><failure ${attributes}>${body}</failure></testcase>`),
    );
    expect(job.rejected).toEqual([]);
    const t = find(job, 't');
    const [first] = t.kind === 'single' ? t.attempts : t.results;
    if (first?.outcome !== 'failed') throw new Error('expected a failure');
    return first.failure;
  };

  test('failure text is kept up to 64 KB', async () => {
    expect((await failure('', 'x'.repeat(65_536))).body).toHaveLength(65_536);
    expect((await failure('', 'x'.repeat(65_537))).body).toHaveLength(65_536);
  });

  test('type, message and body share the 64 KB', async () => {
    const long = 'x'.repeat(65_000);
    const kept = await failure(`type="${'t'.repeat(400)}" message="${long}"`, long);
    expect(kept.type.length + kept.message.length + kept.body.length).toBe(65_536);
  });

  test('an id part is cut at 1,000 characters and the test is kept', async () => {
    const id = async (length: number) =>
      (await parse(suite(`<testcase name="${'n'.repeat(length)}"/>`))).tests[0]?.id.name;
    expect(await id(1000)).toBe('n'.repeat(1000));
    expect(await id(1001)).toMatch(/^n{983}#[0-9a-f]{16}$/);
  });
});
