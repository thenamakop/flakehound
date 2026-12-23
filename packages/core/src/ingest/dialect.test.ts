// What differs between runners (design 3), checked against reports the runners wrote.
import { describe, expect, test } from 'vitest';
import type { Dialect, ParsedJob } from './model.js';
import { parseJUnit } from './parse.js';
import { find, fixture, outcomes, parse, parseFixture, report } from './testing.js';

const names = (job: ParsedJob) => job.tests.map((t) => t.id.name);
const problems = (job: ParsedJob) => job.problems.map((p) => [p.name, p.outcome]);

/** Every report is recognised; without its sign it is not; a dialect set by hand wins. */
function signs(dialect: Dialect, files: string[], sign: RegExp): void {
  test.each(files)('%s is recognised', async (file) => {
    const job = await parseFixture(file);
    expect(job.rejected).toEqual([]);
    expect(job.reports).toEqual([{ report: file, dialect, reason: `signs of ${dialect}` }]);
  });

  test('without the sign the generic dialect is used, unless set by hand', async () => {
    const [chunk] = fixture(files[0] as string).data as Uint8Array[];
    const text = new TextDecoder().decode(chunk);
    expect(text).toMatch(sign);
    const stripped = report('r.xml', text.replace(new RegExp(sign, 'g'), ''));
    expect((await parseJUnit([stripped])).reports[0]?.dialect).toBe('generic');
    expect((await parseJUnit([stripped], { dialect })).reports[0]?.dialect).toBe(dialect);
  });
}

describe('vitest', () => {
  signs(
    'vitest',
    [
      'vitest/main.xml',
      'vitest/passed.xml',
      'vitest/retry.xml',
      'vitest/hooks.xml',
      'vitest/load-error.xml',
      'vitest/unhandled.xml',
      'vitest/projects-default.xml',
      'vitest/projects-named.xml',
      'vitest/coverage.xml',
      'vitest/same-title.xml',
      'vitest/nested-hook.xml',
      'vitest/nested-title.xml',
    ],
    / name="vitest tests"/,
  );

  test('the file is the suite and the source file', async () => {
    const t = find(await parseFixture('vitest/main.xml'), 'checkout > rejects a wrong total');
    expect(t.id).toMatchObject({
      suite: 'tests/checkout.test.js',
      classname: 'tests/checkout.test.js',
    });
    expect(t).toMatchObject({ file: 'tests/checkout.test.js' });
    expect(outcomes(t)).toEqual(['failed']);
  });

  test('suite and classname are paths, so the checkout directory is removed', async () => {
    const job = await parse(
      '<testsuites name="vitest tests"><testsuite name="C:\\w\\a.test.ts"><testcase classname="C:\\w\\a.test.ts" name="a\\b"/></testsuite></testsuites>',
      { checkoutDir: 'C:\\w' },
    );
    expect(job.tests[0]?.id).toEqual({ suite: 'a.test.ts', classname: 'a.test.ts', name: 'a\\b' });
  });

  test('a retry that passed leaves no trace, and soft assertions are one attempt', async () => {
    const retried = await parseFixture('vitest/retry.xml');
    expect(outcomes(find(retried, 'passes on the second try'))).toEqual(['passed']);
    const soft = find(
      await parseFixture('vitest/main.xml'),
      'checkout > fails two soft assertions',
    );
    expect(outcomes(soft)).toEqual(['failed']);
  });

  test('unhandled errors are a run problem, not a test', async () => {
    const job = await parseFixture('vitest/unhandled.xml');
    expect(job.problems).toMatchObject([{ suite: 'vitest unhandled errors', outcome: 'error' }]);
    expect(names(job)).toEqual(['leaves a rejected promise behind']);
  });

  test('a file that fails to load is a run problem', async () => {
    const job = await parseFixture('vitest/load-error.xml');
    expect(problems(job)).toEqual([['load/load.test.js', 'failed']]);
    expect(job.tests).toEqual([]);
  });

  test('a failed describe hook is a run problem', async () => {
    const job = await parseFixture('vitest/hooks.xml');
    expect(problems(job)).toEqual([
      ['broken setup', 'failed'],
      ['broken teardown', 'failed'],
    ]);
    expect(names(job)).toEqual(['broken setup > never runs', 'broken teardown > runs first']);
  });

  test('a failed hook of a nested block is a run problem', async () => {
    const job = await parseFixture('vitest/nested-hook.xml');
    expect(problems(job)).toEqual([['inner', 'failed']]);
    expect(names(job)).toEqual(['outer > inner > never runs']);
  });

  test('a failed test named like a nested block follows the same rule', async () => {
    const job = await parseFixture('vitest/nested-title.xml');
    const inner = job.tests.filter((t) => t.id.name === 'inner');
    expect(inner.map((t) => [t.id.suite, outcomes(t)])).toEqual([
      ['nested-title/followed.test.js', ['failed']],
    ]);
    // Last in its file: it could be a hook of the block, so it is not called a test.
    expect(job.problems.map((p) => [p.suite, p.name])).toEqual([
      ['nested-title/last.test.js', 'inner'],
    ]);
  });

  test('a failed test named like a describe block is a test if a clean one follows it', async () => {
    const job = await parseFixture('vitest/same-title.xml');
    const named = job.tests.filter((t) => ['cart', 'total'].includes(t.id.name));
    expect(named.map((t) => [t.id.suite, t.id.name, outcomes(t)])).toEqual([
      ['same-title/order.test.js', 'cart', ['failed']],
      ['same-title/order.test.js', 'total', ['failed']],
    ]);
    // Last in its file, a test and a failed afterAll look the same.
    expect(problems(job)).toEqual([
      ['cart', 'failed'],
      ['cart', 'failed'],
    ]);
  });

  test('the unclear entries can be read as tests instead', async () => {
    const job = await parseFixture('vitest/same-title.xml', { unclearVitestEntry: 'failed-test' });
    expect(job.problems).toEqual([]);
    expect(job.tests.filter((t) => t.id.name === 'cart')).toHaveLength(3);
  });

  test('the generic dialect has none of these exceptions', async () => {
    const job = await parseFixture('vitest/hooks.xml', { dialect: 'generic' });
    expect(job.problems).toEqual([]);
    expect(job.tests).toHaveLength(4);
  });

  test('a file run in two projects is ambiguous unless the suite name says which', async () => {
    const both = await parseFixture('vitest/projects-default.xml');
    expect(both.tests.map((t) => t.kind)).toEqual(['ambiguous']);
    const named = await parseFixture('vitest/projects-named.xml');
    expect(named.tests.map((t) => [t.kind, t.id.suite])).toEqual([
      ['single', 'node-a projects/shared.test.js'],
      ['single', 'node-b projects/shared.test.js'],
    ]);
  });
});

describe('jest', () => {
  signs(
    'jest',
    [
      'jest/main.xml',
      'jest/main-file.xml',
      'jest/passed.xml',
      'jest/retry.xml',
      'jest/same-name.xml',
      'jest/same-name-file.xml',
      'jest/hooks.xml',
      'jest/load-error.xml',
      'jest/load-error-silent.xml',
      'jest/coverage.xml',
    ],
    / name="jest tests"/,
  );

  test('the file attribute is the suite and is a path', async () => {
    const t = find(await parseFixture('jest/main-file.xml'), 'checkout rejects a wrong total');
    expect(t.id.suite).toBe('main/checkout.test.js');
    const job = await parse(
      '<testsuites name="jest tests"><testsuite name="utils"><testcase classname="c" name="n" file="C:\\w\\a.test.js"/></testsuite></testsuites>',
      { checkoutDir: 'C:\\w' },
    );
    expect(job.tests[0]).toMatchObject({ id: { suite: 'a.test.js' }, file: 'a.test.js' });
  });

  test('without the file attribute the suite name is the suite, so equal names collide', async () => {
    const without = await parseFixture('jest/same-name.xml');
    expect(without.tests.map((t) => [t.kind, t.id.suite])).toEqual([['ambiguous', 'utils']]);
    const withFile = await parseFixture('jest/same-name-file.xml');
    expect(withFile.tests.map((t) => [t.kind, t.id.suite])).toEqual([
      ['single', 'two/a/utils.test.js'],
      ['single', 'two/b/utils.test.js'],
    ]);
  });

  test('a suite that fails to load is a run problem', async () => {
    const job = await parseFixture('jest/load-error.xml');
    expect(problems(job)).toEqual([
      ['load/load.test.js', 'error'],
      ['load/load.test.js', 'failed'],
    ]);
    expect(names(job)).toEqual(['passes']);
    expect(job.tests[0]?.id.suite).toBe('undefined');
  });

  test('a failed afterAll is a run problem; a failed beforeAll is a failed test', async () => {
    const job = await parseFixture('jest/hooks.xml');
    expect(job.problems).toMatchObject([
      { name: expect.stringMatching(/^Test execution failure/), outcome: 'failed' },
    ]);
    expect(outcomes(find(job, 'broken setup never runs'))).toEqual(['failed']);
    expect(outcomes(find(job, 'broken teardown runs first'))).toEqual(['passed']);
  });

  test('a retry leaves no trace', async () => {
    const job = await parseFixture('jest/retry.xml');
    expect(outcomes(find(job, 'passes on the second try'))).toEqual(['passed']);
  });
});

describe('pytest', () => {
  signs(
    'pytest',
    [
      'pytest/main.xml',
      'pytest/passed.xml',
      'pytest/retry.xml',
      'pytest/collect-error.xml',
      'pytest/internal-error.xml',
      'pytest/coverage.xml',
      'pytest/no-tests.xml',
    ],
    / name="pytest tests"/,
  );

  test('a failure and a cleanup error for one test are one failed attempt', async () => {
    const t = find(await parseFixture('pytest/main.xml'), 'test_fails_and_cleanup_fails');
    expect(t).toMatchObject({ kind: 'single', reported: 'failed' });
    expect(outcomes(t)).toEqual(['failed']);
    const generic = await parseFixture('pytest/main.xml', { dialect: 'generic' });
    expect(find(generic, 'test_fails_and_cleanup_fails').kind).toBe('ambiguous');
  });

  test('only that exact pair in one report is merged', async () => {
    const entry = (tag: string) => `<testcase name="t"><${tag}/></testcase>`;
    const kind = async (...reports: string[]) =>
      (
        await parseJUnit(
          reports.map((entries, i) => report(`${i}.xml`, `<testsuite>${entries}</testsuite>`)),
          { dialect: 'pytest' },
        )
      ).tests[0]?.kind;
    expect(await kind(entry('error') + entry('failure'))).toBe('single');
    expect(await kind(entry('failure'), entry('error'))).toBe('ambiguous');
    expect(await kind(entry('error') + entry('error'))).toBe('ambiguous');
    expect(await kind(`${entry('failure')}<testcase name="t"/>`)).toBe('ambiguous');
    expect(await kind(entry('failure') + entry('error') + entry('error'))).toBe('ambiguous');
  });

  test('the repeated entries of pytest-rerunfailures are ambiguous, never attempts', async () => {
    const job = await parseFixture('pytest/retry.xml');
    expect(job.tests.map((t) => [t.id.name, t.kind, outcomes(t)])).toEqual([
      ['test_fails_every_time', 'ambiguous', ['passed', 'passed', 'failed']],
      ['test_passes_on_the_second_try', 'ambiguous', ['passed', 'passed']],
    ]);
  });

  test.each([
    ['pytest/collect-error.xml', 'collect.test_collect'],
    ['pytest/internal-error.xml', 'internal'],
  ])('%s holds a run problem, not a test', async (file, name) => {
    const job = await parseFixture(file);
    expect(problems(job)).toEqual([[name, 'error']]);
    expect(job.tests).toEqual([]);
  });
});

describe('gotestsum', () => {
  signs(
    'gotestsum',
    [
      'go/main.xml',
      'go/passed.xml',
      'go/panic.xml',
      'go/testmain.xml',
      'go/rerun.xml',
      'go/count.xml',
      'go/build-error.xml',
      'go/coverage.xml',
    ],
    /<property name="go\.version"[^>]*><\/property>/,
  );

  test('repeated names in one package are attempts, in document order', async () => {
    const job = await parseFixture('go/rerun.xml');
    const once = find(job, 'TestPassesOnRerun');
    expect(once).toMatchObject({ kind: 'single', reported: 'failed' });
    expect(outcomes(once)).toEqual(['failed', 'passed']);
    expect(once).not.toHaveProperty('repeated');
    expect(once).toMatchObject({
      attempts: [{ durationMs: expect.any(Number) }, { durationMs: 10 }],
    });
  });

  test('a failure and two passes mean repeated on purpose', async () => {
    const parent = find(await parseFixture('go/rerun.xml'), 'TestParent');
    expect(outcomes(parent)).toEqual(['failed', 'passed', 'passed']);
    expect(parent).toMatchObject({ repeated: true });
    const counted = find(await parseFixture('go/count.xml'), 'TestSometimesFails');
    expect(outcomes(counted)).toHaveLength(10);
    expect(counted).toMatchObject({ kind: 'single', reported: 'failed', repeated: true });
  });

  test('across reports or across package entries a repeated name is ambiguous', async () => {
    const one = '<testsuite name="p"><testcase classname="p" name="T"/></testsuite>';
    const options = { dialect: 'gotestsum' as const };
    const reports = await parseJUnit([report('a.xml', one), report('b.xml', one)], options);
    expect(reports.tests.map((t) => t.kind)).toEqual(['ambiguous']);
    const packages = await parse(`<testsuites>${one}${one}</testsuites>`, options);
    expect(packages.tests.map((t) => t.kind)).toEqual(['ambiguous']);
  });

  test('without the dialect a repeated name is ambiguous', async () => {
    const job = await parseFixture('go/rerun.xml', { dialect: 'generic' });
    expect(job.tests.every((t) => t.kind === 'ambiguous')).toBe(true);
  });

  test.each(['go/testmain.xml', 'go/build-error.xml'])(
    'TestMain in %s is a run problem',
    async (file) => {
      const job = await parseFixture(file);
      expect(problems(job)).toEqual([['TestMain', 'failed']]);
      expect(names(job)).not.toContain('TestMain');
    },
  );

  test('a test called TestMain inside a package stays a test', async () => {
    const job = await parse(
      '<testsuite name="p"><testcase classname="p" name="TestMain"/></testsuite>',
      { dialect: 'gotestsum' },
    );
    expect(names(job)).toEqual(['TestMain']);
  });
});

const PASSED_SETUP_SCRIPT = (report: string) => ({
  report,
  message: 'ignored 1 entry that is not a test and has no failure or error',
});

describe('nextest', () => {
  signs(
    'nextest',
    [
      'nextest/main.xml',
      'nextest/passed.xml',
      'nextest/exec-error.xml',
      'nextest/setup-failure.xml',
    ],
    / uuid="[^"]*"/,
  );

  test.each([
    ['tests::flaky_pass', ['failed', 'passed'], 'passed'],
    ['tests::flaky_fail', ['failed', 'passed'], 'failed'],
    ['tests::wrong_total', ['failed', 'failed', 'failed'], 'failed'],
  ])('%s gives the attempts and the decision of the runner', async (name, attempts, reported) => {
    const job = await parseFixture('nextest/main.xml');
    const t = find(job, name);
    expect(outcomes(t)).toEqual(attempts);
    expect(t).toMatchObject({ reported });
    expect(job.warnings).toEqual([PASSED_SETUP_SCRIPT('nextest/main.xml')]);
  });

  test('a test that could not be started has an error in every attempt', async () => {
    const t = find(await parseFixture('nextest/exec-error.xml'), 'b_cannot_start');
    expect(outcomes(t)).toEqual(['error', 'error', 'error']);
  });

  test('a setup script is not a test, and a failed one is a run problem', async () => {
    const passed = await parseFixture('nextest/passed.xml');
    expect(names(passed)).not.toContain('prepare');
    expect(passed.problems).toEqual([]);
    expect(passed.warnings).toEqual([PASSED_SETUP_SCRIPT('nextest/passed.xml')]);
    const failed = await parseFixture('nextest/setup-failure.xml');
    expect(problems(failed)).toEqual([['broken', 'failed']]);
    expect(failed.tests).toEqual([]);
  });
});

describe('surefire', () => {
  signs(
    'surefire',
    [
      'surefire/main-TEST-example.CartTest.xml',
      'surefire/main-TEST-example.BrokenSetupTest.xml',
      'surefire/main-TEST-example.FlakeOnlyTest.xml',
      'surefire/main-TEST-example.PassTest.xml',
      'surefire/rerun-TEST-example.CartTest.xml',
      'surefire/rerun-TEST-example.BrokenSetupTest.xml',
      'surefire/flake-count-TEST-example.FlakeOnlyTest.xml',
      'surefire/flake-pass-TEST-example.FlakeOnlyTest.xml',
      'surefire/passed-TEST-example.PassTest.xml',
    ],
    /xsi:noNamespaceSchemaLocation="[^"]*"/,
  );

  test.each([
    ['failsOnce', 'flakyFailure', ['failed', 'passed']],
    ['errorsOnce', 'flakyError', ['error', 'passed']],
    ['wrongTotal', 'rerunFailure', ['failed', 'failed', 'failed']],
    ['throwsUnexpected', 'rerunError', ['error', 'error', 'error']],
  ])('%s: %s is read as attempts', async (name, _element, attempts) => {
    const job = await parseFixture('surefire/rerun-TEST-example.CartTest.xml');
    expect(outcomes(find(job, name))).toEqual(attempts);
  });

  test('the report gives no time for the later failed attempts, so it stays unknown', async () => {
    const job = await parseFixture('surefire/rerun-TEST-example.CartTest.xml');
    const attempts = (name: string) => {
      const t = find(job, name);
      return t.kind === 'single' ? t.attempts : t.results;
    };
    const time = { durationMs: expect.any(Number) };
    const unknown = { durationMs: null };
    expect(attempts('failsOnce')).toMatchObject([unknown, time]);
    expect(attempts('wrongTotal')).toMatchObject([time, unknown, unknown]);
  });

  test('a failed @BeforeAll is a test called initializationError', async () => {
    const job = await parseFixture('surefire/main-TEST-example.BrokenSetupTest.xml');
    expect(outcomes(find(job, 'initializationError'))).toEqual(['error']);
    expect(job.problems).toEqual([]);
  });
});

describe('playwright', () => {
  signs(
    'playwright',
    [
      'playwright/main.xml',
      'playwright/main-retries.xml',
      'playwright/passed.xml',
      'playwright/hooks.xml',
      'playwright/load-error.xml',
      'playwright/global-setup.xml',
    ],
    /(?<=<testsuites) id=""/,
  );

  const inProject = (job: ParsedJob, project: string, name: string) => {
    const found = job.tests.find(
      (t) => t.id.suite === `checkout.spec.js\u001f${project}` && t.id.name === name,
    );
    if (!found) throw new Error(`no test ${name} in ${project}`);
    return found;
  };

  test('each browser project has its own id', async () => {
    const job = await parseFixture('playwright/main.xml');
    expect(job.tests).toHaveLength(16);
    expect(job.tests.every((t) => t.kind === 'single')).toBe(true);
    for (const project of ['chromium', 'firefox']) {
      expect(inProject(job, project, 'checkout › adds items').id.classname).toBe(
        'checkout.spec.js',
      );
    }
  });

  test('no other dialect uses hostname', async () => {
    const job = await parseFixture('vitest/passed.xml');
    expect(job.tests[0]?.id.suite).toBe('pass/pass.test.js');
  });

  test('with includeRetries the retries are attempts; without it a retry looks like a pass', async () => {
    const retries = await parseFixture('playwright/main-retries.xml');
    const flaky = inProject(retries, 'firefox', 'checkout › passes on retry');
    expect(outcomes(flaky)).toEqual(['failed', 'passed']);
    expect(flaky).toMatchObject({ reported: 'passed' });
    const broken = inProject(retries, 'chromium', 'checkout › rejects a wrong total');
    expect(outcomes(broken)).toEqual(['failed', 'failed']);
    const without = await parseFixture('playwright/main.xml');
    expect(outcomes(inProject(without, 'firefox', 'checkout › passes on retry'))).toEqual([
      'passed',
    ]);
  });

  test('a failed beforeAll or afterAll is an error on the test in the block', async () => {
    const job = await parseFixture('playwright/hooks.xml');
    expect(job.tests).toHaveLength(4);
    for (const t of job.tests) expect(outcomes(t)[0]).toBe('error');
    expect(job.problems).toEqual([]);
  });
});
