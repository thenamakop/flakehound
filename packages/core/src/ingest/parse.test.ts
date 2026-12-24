import { readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseJUnit } from './parse.js';
import { find, outcomes, parse, parseFixture, report, suite } from './testing.js';

const testcase = (children: string) =>
  suite(`<testcase classname="c" name="t" time="0.5">${children}</testcase>`);
const F = '<failure message="boom" type="E">at x</failure>';
const E = '<error message="bang" type="E2"/>';
const flaky = '<flakyFailure message="first" time="0.1"/>';
const flakyE = '<flakyError message="first"/>';
const rerun = '<rerunFailure message="again" time="0.2"/>';
const rerunE = '<rerunError message="again"/>';

describe('attempts: every row of design 3.4', () => {
  test.each([
    ['no child element', '', ['passed'], 'passed'],
    ['output only', '<system-out>log</system-out>', ['passed'], 'passed'],
    ['skipped', '<skipped/>', ['skipped'], 'skipped'],
    ['one failure', F, ['failed'], 'failed'],
    ['one error', E, ['error'], 'failed'],
    ['several failures are one attempt', F + F + E, ['failed'], 'failed'],
    ['flaky elements only', flaky + flakyE, ['failed', 'error', 'passed'], 'passed'],
    ['failure and reruns', F + rerun + rerun, ['failed', 'failed', 'failed'], 'failed'],
    ['reruns written before the failure', rerunE + E, ['error', 'error'], 'failed'],
    ['failure and flaky: the runner failed a pass', F + flaky, ['failed', 'passed'], 'failed'],
  ])('%s', async (_row, children, expected, reported) => {
    const job = await parse(testcase(children));
    const t = find(job, 't');
    expect(outcomes(t)).toEqual(expected);
    expect(t).toMatchObject({ kind: 'single', reported });
    expect(job.warnings).toEqual([]);
  });

  test.each([
    ['skipped and failure', `<skipped/>${F}`, 'failed'],
    ['skipped and error', `<skipped/>${E}`, 'error'],
    ['rerun failure without a main failure', rerun, 'failed'],
    ['rerun error without a main failure', rerunE, 'error'],
    ['flaky and rerun', flaky + rerun, 'failed'],
    ['flaky error and rerun', flakyE + rerun, 'error'],
    ['error and flaky', E + flaky, 'error'],
  ])('any other mix is one attempt of the written type, with a warning: %s', async (...row) => {
    const [, children, outcome] = row;
    const job = await parse(testcase(children));
    const t = find(job, 't');
    expect(outcomes(t)).toEqual([outcome]);
    // Design 3.4 writes `failed` in the `reported` column for every failing row.
    expect(t).toMatchObject({ reported: 'failed' });
    expect(job.warnings).toHaveLength(1);
  });

  test('the main failure is the first attempt, with the time of the test case', async () => {
    const t = find(await parse(testcase(rerun + F)), 't');
    expect(t).toMatchObject({
      attempts: [
        { durationMs: 500, failure: { message: 'boom', type: 'E', body: 'at x' } },
        { durationMs: 200, failure: { message: 'again' } },
      ],
    });
  });

  test('the passing attempt after flaky failures has the time of the test case', async () => {
    const t = find(await parse(testcase(flaky + flakyE)), 't');
    expect(t).toMatchObject({
      attempts: [{ durationMs: 100 }, { durationMs: null }, { durationMs: 500 }],
    });
  });

  test('the body includes a stack trace element and not the output', async () => {
    const t = find(
      await parse(
        testcase(
          '<rerunFailure message="m"><stackTrace><![CDATA[at A]]></stackTrace><system-out>noise</system-out></rerunFailure><failure message="m">at B</failure>',
        ),
      ),
      't',
    );
    expect(t).toMatchObject({
      attempts: [{ failure: { body: 'at B' } }, { failure: { body: 'at A' } }],
    });
  });
});

describe('ids', () => {
  test('are three parts, so joined names that are equal keep different ids', async () => {
    const job = await parse(
      suite('<testcase classname="a::b" name="c"/><testcase classname="a" name="b::c"/>'),
    );
    expect(job.tests.map((t) => t.kind)).toEqual(['single', 'single']);
  });

  test('the generic suite holds every enclosing suite, and nesting cannot be imitated', async () => {
    const job = await parse(
      `<testsuites name="x"><testsuite name="a"><testsuite name="b"><testcase name="t"/></testsuite></testsuite><testsuite name="a b"><testcase name="t"/></testsuite></testsuites>`,
    );
    expect(job.tests.map((t) => t.id.suite)).toEqual(['a\u001fb', 'a b']);
    expect(job.tests.every((t) => t.kind === 'single')).toBe(true);
  });

  test('the file attribute is kept next to the id, not in it', async () => {
    const job = await parse(suite('<testcase name="t" file="src\\a.ts"/>'));
    expect(job.tests[0]).toMatchObject({
      id: { suite: 's', classname: '', name: 't' },
      file: 'src/a.ts',
    });
  });

  test('tests come out sorted, whatever order the report has', async () => {
    const job = await parse(suite('<testcase name="b"/><testcase name="a"/>'));
    expect(job.tests.map((t) => t.id.name)).toEqual(['a', 'b']);
  });

  test('a test called __proto__ is an ordinary test', async () => {
    const job = await parse(suite('<testcase classname="__proto__" name="__proto__"/>'));
    expect(job.tests).toMatchObject([{ kind: 'single', id: { name: '__proto__' } }]);
  });
});

describe('ambiguous ids (design 1.5)', () => {
  test('a repeated id is ambiguous and never read as a retry', async () => {
    const job = await parse(
      suite(`<testcase name="t" file="a.ts">${F}</testcase><testcase name="t" file="a.ts"/>`),
    );
    expect(job.tests).toEqual([
      {
        kind: 'ambiguous',
        id: { suite: 's', classname: '', name: 't' },
        files: ['a.ts'],
        results: [
          expect.objectContaining({ outcome: 'failed' }),
          expect.objectContaining({ outcome: 'passed' }),
        ],
      },
    ]);
  });

  test('all report files of the job count together', async () => {
    const one = suite('<testcase name="t" file="a.ts"/>');
    const two = suite(`<testcase name="t" file="b.ts">${F}</testcase>`);
    const job = await parseJUnit([report('one.xml', one), report('two.xml', two)]);
    expect(job.tests).toMatchObject([{ kind: 'ambiguous', files: ['a.ts', 'b.ts'] }]);
  });
});

describe('entries outside a test case', () => {
  test('a failure directly in a suite is a run problem, so it is not lost', async () => {
    const job = await parse(suite('<testcase name="t"/><error message="class failed"/>'));
    expect(job.problems).toMatchObject([{ suite: 's', failure: { message: 'class failed' } }]);
    expect(job.tests).toHaveLength(1);
  });

  test('a named entry that is not a test and has no failure is counted, without a warning', async () => {
    const entries =
      '<testcase classname="c" name="prepare"/><testcase classname="c" name="clean"><skipped/></testcase>';
    const job = await parse(suite(entries, '@setup-script:db'), { dialect: 'nextest' });
    expect(job.tests).toEqual([]);
    expect(job.problems).toEqual([]);
    expect(job.warnings).toEqual([]);
    expect(job.notTests).toBe(2);
  });

  test.each([
    ['<skipped/>', 'ignored 1 entry of an unknown kind'],
    ['<skipped/><skipped/>', 'ignored 2 entries of an unknown kind'],
  ])('an entry of an unknown kind gives a warning: %s', async (entries, message) => {
    const job = await parse(suite(entries));
    expect(job.warnings).toEqual([{ report: 'report.xml', message }]);
    expect(job.notTests).toBe(0);
  });

  test('a test case inside a test case rejects the report', async () => {
    const job = await parse(suite('<testcase name="a"><testcase name="b"/></testcase>'));
    expect(job.tests).toEqual([]);
    expect(job.rejected).toHaveLength(1);
  });
});

describe('dialect choice (design 3.7)', () => {
  test('without a sign the generic dialect is used and says why', async () => {
    const job = await parse(suite('<testcase name="t"/>'));
    expect(job.reports).toEqual([
      { report: 'report.xml', dialect: 'generic', reason: 'no sign of a known runner' },
    ]);
  });

  test('two matching signs give the generic dialect', async () => {
    const job = await parse(
      '<testsuites name="jest tests"><testsuite name="s"><properties><property name="go.version" value="go1"/></properties><testcase name="t"/></testsuite></testsuites>',
    );
    expect(job.reports[0]).toMatchObject({
      dialect: 'generic',
      reason: 'signs of jest and gotestsum',
    });
  });

  test('a dialect set by hand wins', async () => {
    const job = await parse('<testsuites name="jest tests"/>', { dialect: 'pytest' });
    expect(job.reports[0]).toMatchObject({ dialect: 'pytest', reason: 'set by hand' });
  });
});

describe('a suite that counts more failures than it shows', () => {
  const F = '<failure message="boom"/>';
  const E = '<error message="bang"/>';
  const of = (name: string, children = '') =>
    `<testcase classname="c" name="${name}">${children}</testcase>`;
  const missing = async (attributes: string, cases: string) =>
    (await parse(`<testsuite name="s" ${attributes}>${cases}</testsuite>`)).missing;
  const short = (declared: number, shown: number) => [
    { report: 'report.xml', suite: 's', declared, shown },
  ];

  test.each([
    ['one of two failures is not there', 'failures="2"', of('a', F) + of('b'), short(2, 1)],
    ['a suite without test cases', 'failures="1" errors="1"', '', short(2, 0)],
    ['several failures of one case are one', 'failures="2"', of('a', F + F), short(2, 1)],
    ['a case with both counts twice', 'failures="1" errors="1"', of('a', F + E), []],
    ['two errors of one case are one', 'errors="2"', of('a', E + E), short(2, 1)],
    [
      'a retry that passed is not a failure',
      'failures="1"',
      of('a', '<flakyFailure/>'),
      short(1, 0),
    ],
    ['an error outside any test case counts', 'errors="1"', E + of('a'), []],
    ['fewer declared than shown is fine', 'failures="0"', of('a', F) + of('b', E), []],
    ['no counts', '', of('a', F), []],
    ['a count that is no number', 'failures="many" errors="-1"', of('a'), []],
  ])('%s', async (_row, attributes, cases, expected) => {
    expect(await missing(attributes, cases)).toEqual(expected);
  });

  test('a suite that holds suites is not compared', async () => {
    const inner = `<testsuite name="s" failures="1">${of('a', F)}</testsuite>`;
    const job = await parse(
      `<testsuites><testsuite name="all" failures="5">${inner}</testsuite></testsuites>`,
    );
    expect(job.missing).toEqual([]);
  });

  const root = (attributes: string, suites: string) =>
    parse(`<testsuites ${attributes}>${suites}</testsuites>`);
  const one = (attributes: string, children: string) =>
    `<testsuite name="s" ${attributes}>${of('a', children)}${of('b')}</testsuite>`;
  const atTop = (declared: number, shown: number) => [
    { report: 'report.xml', suite: null, declared, shown },
  ];
  const go =
    '<testsuite name="g"><properties><property name="go.version"/></properties></testsuite>';

  test.each([
    ['a failure that only the top counts', 'failures="2"', one('failures="1"', F), atTop(2, 1)],
    ['an error that only the top counts', 'errors="2"', one('errors="1"', E), atTop(2, 1)],
    ['a suite that is not there at all', 'failures="1"', one('', ''), atTop(1, 0)],
    ['one of each is added up', 'failures="1" errors="1"', one('', F), atTop(2, 1)],
    ['what the suites show', 'failures="1" errors="1"', one('', F + E), []],
    ['fewer than the suites show', 'failures="0"', one('', F), []],
    ['a failure outside any suite is shown too', 'errors="2"', E + one('', E), []],
    // gotestsum's `errors` at the top also counts lines that the build wrote.
    ['the errors at the top of a Go report', 'failures="1" errors="2"', go + one('', F), []],
    ['the failures at the top of a Go report', 'failures="2"', go + one('', F), atTop(2, 1)],
  ])('at the top of a report: %s', async (_row, attributes, suites, expected) => {
    expect((await root(attributes, suites)).missing).toEqual(expected);
  });

  test('the top says nothing more where a suite is named already', async () => {
    const job = await root('failures="2"', one('failures="2"', F));
    expect(job.missing).toEqual(short(2, 1));
  });

  test('a rejected report adds nothing', async () => {
    const job = await parse('<testsuite name="s" failures="1"></testsuite><more/>');
    expect([job.rejected.length, job.missing]).toEqual([1, []]);
  });

  test('at most 100 are listed', async () => {
    const one = '<testsuite name="s" failures="1"/>';
    const job = await parse(`<testsuites>${one.repeat(150)}</testsuites>`);
    expect(job.missing).toHaveLength(100);
  });

  test('no report of a real runner does', async () => {
    const folder = new URL('../../test/fixtures/', import.meta.url);
    const files = readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.xml'));
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      expect([file, (await parseFixture(file)).missing]).toEqual([file, []]);
    }
  });
});
