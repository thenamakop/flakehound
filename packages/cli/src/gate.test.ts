// `flakeverdict gate`, through the built bundle (ticket 27, design 9.6 and 11.2).
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { formatQuarantine, type QuarantineEntry } from '@flakeverdict/core';
import { describe, expect, test } from 'vitest';
import { BUNDLE, cli, environment, FIXTURES, folder, git, repository, write } from './testing.js';

const FILE = '.flakeverdict/quarantine.json';
const REPORT = join(FIXTURES, 'report.mjs');

const entry = (name: string, change: Partial<QuarantineEntry> = {}): QuarantineEntry => ({
  id: ['s', 'c', name],
  file: null,
  reason: 'flaky',
  owner: 'alex',
  addedAt: '2026-01-01',
  expiresAt: '2999-01-01',
  ...change,
});
const quarantine = (...entries: QuarantineEntry[]) => ({ [FILE]: formatQuarantine(entries) });

/** `gate -- node report.mjs r.xml <exit> <tests>`, in a repository with `a` quarantined. */
function run(
  exit: number,
  tests: string[],
  {
    files = quarantine(entry('a')) as Record<string, string>,
    flags = [] as string[],
    base = true,
    report = 'r.xml',
  } = {},
) {
  const { cwd, commit } = repository(files);
  const from = base ? ['--base', commit] : [];
  const command = [process.execPath, REPORT, report, String(exit), ...tests];
  return cli(['gate', 'r.xml', ...from, ...flags, '--', ...command], { cwd });
}

/** A report that is already there, for the forms of `gate` that run nothing. */
function written(tests: string[], files = quarantine(entry('a'))) {
  const { cwd, commit } = repository(files);
  write(cwd, {
    'r.xml': `<testsuites><testsuite name="s">${tests
      .map((t) => {
        const [name, outcome] = t.split('=');
        const failure = outcome === 'fail' ? '<failure message="boom"/>' : '';
        return `<testcase classname="c" name="${name}">${failure}</testcase>`;
      })
      .join('')}</testsuite></testsuites>`,
  });
  return { cwd, commit };
}

describe('gate with a command', () => {
  test('turns red green when every failure is quarantined, and says so', () => {
    const { code, stdout } = run(1, ['a=fail', 'b=pass']);
    expect(stdout).toContain(
      'result changed to pass: all 1 reported failures are quarantined. Report files read: 1. Any other failure cause in this step is hidden.',
    );
    expect(code).toBe(0);
  });

  test('stays red when a failure is not quarantined, with its verdict', () => {
    const { code, stdout } = run(1, ['a=fail', 'b=fail']);
    expect(code).toBe(1);
    expect(stdout).toContain('s > c > b');
    expect(stdout).toContain('new failure');
  });

  test('passes a passed run', () => {
    const { code, stdout } = run(0, ['a=pass']);
    expect(code).toBe(0);
    expect(stdout).toContain('tests passed');
  });

  test('stays green, and says so, when a passed run reports failures', () => {
    const { code, stdout } = run(0, ['b=fail']);
    expect(code).toBe(0);
    expect(stdout).toContain('the runner passed, but the report has 1 failure');
  });

  test('stays red when the runner failed outside the reported tests', () => {
    const { code, stdout } = run(1, ['a=pass']);
    expect(code).toBe(1);
    expect(stdout).toContain('the runner failed outside the reported tests');
  });

  test.each([2, 3, 100])('exit code %i is not "tests failed", so nothing turns green', (exit) => {
    const { code, stdout } = run(exit, ['a=fail']);
    expect(code).toBe(1);
    expect(stdout).toContain('a problem other than failed tests');
  });

  test('for cargo-nextest, only 100 says that tests failed', () => {
    const flags = ['--dialect', 'nextest'];
    expect(run(100, ['a=fail'], { flags }).code).toBe(0);
    expect(run(1, ['a=fail'], { flags }).code).toBe(1);
  });

  test('rejects a report from before the command', () => {
    const { cwd, commit } = written(['a=fail']);
    const past = new Date(Date.now() - 60_000);
    utimesSync(join(cwd, 'r.xml'), past, past);
    const command = [process.execPath, REPORT, 'none', '1'];
    const { code, stdout } = cli(['gate', 'r.xml', '--base', commit, '--', ...command], { cwd });
    expect(code).toBe(1);
    expect(stdout).toContain('r.xml is older than this test run, so it was rejected');
  });

  test.each([
    [0, 0],
    [1, 1],
  ])('with no report and runner exit %i, ends with %i', (exit, expected) => {
    const { code, stdout } = run(exit, [], { report: 'none' });
    expect(code).toBe(expected);
    expect(stdout).toContain('no report matches r.xml');
  });

  test('ends with 2 when the command can not be started', () => {
    const { cwd } = repository();
    expect(cli(['gate', 'r.xml', '--', 'no-such-command-zz'], { cwd }).code).toBe(2);
  });

  test('takes the command as one quoted text too', () => {
    const { cwd, commit } = repository(quarantine(entry('a')));
    const command = `"${process.execPath}" "${REPORT}" r.xml 1 a=fail`;
    const { code } = cli(['gate', 'r.xml', '--base', commit, '--', command], { cwd });
    expect(code).toBe(0);
  });

  test('keeps the words of the command apart', () => {
    const { cwd } = repository();
    const command = [process.execPath, '-p', 'process.argv[1]', 'two words'];
    const { stdout } = cli(['gate', 'r.xml', '--', ...command], { cwd });
    expect(stdout).toContain('two words\n');
  });
});

describe('where quarantine comes from', () => {
  test('a change in the working tree has no effect, and the message explains', () => {
    const { cwd, commit } = repository();
    write(cwd, quarantine(entry('a')));
    const command = [process.execPath, REPORT, 'r.xml', '1', 'a=fail'];
    const { code, stdout } = cli(['gate', 'r.xml', '--base', commit, '--', ...command], { cwd });
    expect(code).toBe(1);
    expect(stdout).toContain(
      'this failure would be quarantined once the entry is on the base branch; merging this PR with this test red is expected',
    );
  });

  test('git replace has no effect', () => {
    const { cwd, commit } = repository();
    write(cwd, quarantine(entry('a')));
    git(cwd, 'add', '--all');
    git(cwd, 'commit', '--quiet', '--message', 'quarantine it myself');
    git(cwd, 'replace', commit, 'HEAD');
    expect(git(cwd, 'show', `${commit}:${FILE}`)).toContain('"a"');
    const command = [process.execPath, REPORT, 'r.xml', '1', 'a=fail'];
    const { code } = cli(['gate', 'r.xml', '--base', commit, '--', ...command], { cwd });
    expect(code).toBe(1);
  });

  test('name rules and aliases come from the base commit too', () => {
    const { cwd, commit } = repository(quarantine(entry('a')));
    const alias = { from: ['s', 'c', 'b'], to: ['s', 'c', 'a'] };
    write(cwd, { '.flakeverdict/config.json': JSON.stringify({ identity: { aliases: [alias] } }) });
    const command = [process.execPath, REPORT, 'r.xml', '1', 'b=fail'];
    const { code } = cli(['gate', 'r.xml', '--base', commit, '--', ...command], { cwd });
    expect(code).toBe(1);
  });

  test('without --base it counts as empty, and the message says how to add it', () => {
    const { code, stdout } = run(1, ['a=fail'], { base: false });
    expect(code).toBe(1);
    expect(stdout).toContain('quarantine was not applied; add --base <commit>');
  });

  test('--base must be a full commit id', () => {
    const { cwd } = repository();
    const { code, stderr } = cli(['gate', 'r.xml', '--base', 'HEAD', '--runner-exit', '1'], {
      cwd,
    });
    expect(code).toBe(2);
    expect(stderr).toContain('full commit id');
  });

  test.each([
    ['a commit that the checkout does not hold', quarantine(entry('a')), 'f'.repeat(40)],
    ['a damaged file', { [FILE]: '{' }, null],
  ])('%s gives an empty quarantine', (_, files, other) => {
    const { cwd, commit } = repository(files);
    const command = [process.execPath, REPORT, 'r.xml', '1', 'a=fail'];
    const base = other ?? commit;
    const { code, stdout } = cli(['gate', 'r.xml', '--base', base, '--', ...command], { cwd });
    expect(code).toBe(1);
    expect(stdout).toContain('quarantine could not be read, so it was treated as empty');
  });

  test.each([
    ['pull_request', { pull_request: { base: { sha: 'BASE' } } }, 'refs/pull/1/merge'],
    ['merge_group', { merge_group: { base_sha: 'BASE' } }, 'refs/heads/gh-readonly-queue/main/x'],
    ['push to the default branch', { repository: { default_branch: 'trunk' } }, 'refs/heads/trunk'],
  ])('on GitHub, a %s event names the commit', (_, event, ref) => {
    const { cwd, commit } = repository(quarantine(entry('a')));
    write(cwd, { 'event.json': JSON.stringify(event).replace('BASE', commit) });
    // `HEAD` has no quarantine, so only the commit that the event names can turn this green.
    git(cwd, 'rm', '--quiet', '-r', '.flakeverdict');
    git(cwd, 'commit', '--quiet', '--message', 'without');
    const env = {
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_PATH: join(cwd, 'event.json'),
      GITHUB_REF: ref,
      GITHUB_SHA: commit,
    };
    const command = [process.execPath, REPORT, 'r.xml', '1', 'a=fail'];
    const other = git(cwd, 'rev-parse', 'HEAD');
    // `--base` does not overrule the event.
    const { code, stdout } = cli(['gate', 'r.xml', '--base', other, '--', ...command], {
      cwd,
      env,
    });
    expect(stdout).toContain('result changed to pass');
    expect(code).toBe(0);
  });

  test('on GitHub, a push to another branch names no commit', () => {
    const { cwd, commit } = repository(quarantine(entry('a')));
    write(cwd, { 'event.json': '{"repository":{"default_branch":"trunk"}}' });
    const env = {
      GITHUB_ACTIONS: 'true',
      GITHUB_EVENT_PATH: join(cwd, 'event.json'),
      GITHUB_REF: 'refs/heads/feature',
      GITHUB_SHA: commit,
    };
    const command = [process.execPath, REPORT, 'r.xml', '1', 'a=fail'];
    const { code, stdout } = cli(['gate', 'r.xml', '--', ...command], { cwd, env });
    expect(code).toBe(1);
    expect(stdout).toContain('--base <commit>');
  });

  test('on GitHub, a changed result is written to the job summary', () => {
    const { cwd, commit } = repository(quarantine(entry('a')));
    const summary = join(cwd, 'summary.md');
    const env = { GITHUB_STEP_SUMMARY: summary };
    const command = [process.execPath, REPORT, 'r.xml', '1', 'a=fail'];
    cli(['gate', 'r.xml', '--base', commit, '--', ...command], { cwd, env });
    expect(readFileSync(summary, 'utf8')).toContain('result changed to pass');
  });
});

describe('what never excuses a failure', () => {
  test('an expired entry', () => {
    const files = quarantine(entry('a', { expiresAt: '2026-12-01' }));
    const { code, stdout } = run(1, ['a=fail'], { files });
    expect(code).toBe(1);
    expect(stdout).toContain('quarantine for s > c > a expired on 2026-12-01');
  });

  test('an entry for another file', () => {
    const files = quarantine(entry('a', { file: 'src/a.test.ts' }));
    const { code, stdout } = run(1, ['a=fail@src/b.test.ts'], { files });
    expect(code).toBe(1);
    expect(stdout).toContain('quarantine does not apply: the entry is for src/a.test.ts');
  });

  test('an ambiguous id', () => {
    const { code, stdout } = run(1, ['a=fail@x.ts', 'a=fail@y.ts']);
    expect(code).toBe(1);
    expect(stdout).toContain('quarantine does not apply: 2 tests share this id');
  });

  test('Jest without the file', () => {
    const { code, stdout } = run(1, ['a=fail'], { flags: ['--dialect', 'jest'] });
    expect(code).toBe(1);
    expect(stdout).toContain('addFileAttribute');
  });

  test('a problem outside any test', () => {
    const { cwd, commit } = repository(quarantine(entry('a')));
    const problem = `<testcase classname="Test suite failed to run" name=" Test execution failure: x"><failure message="boom"/></testcase>`;
    write(cwd, { 'r.xml': `<testsuites><testsuite name="s">${problem}</testsuite></testsuites>` });
    const args = ['gate', 'r.xml', '--base', commit, '--dialect', 'jest', '--runner-exit', '1'];
    const { code, stdout } = cli([...args, '--started-at', '2020-01-01T00:00:00Z'], { cwd });
    expect(code).toBe(1);
    expect(stdout).toContain('problem outside any test');
  });
});

describe('gate with --runner-exit, or with no result', () => {
  const past = '2020-01-01T00:00:00Z';
  const gate = (tests: string[], flags: string[]) => {
    const { cwd, commit } = written(tests);
    return cli(['gate', 'r.xml', '--base', commit, ...flags], { cwd });
  };

  test('without --started-at, quarantine is advice only', () => {
    const { code, stdout } = gate(['a=fail'], ['--runner-exit', '1']);
    expect(code).toBe(1);
    expect(stdout).toContain(
      'quarantine is shown as advice only, because the report could be from an earlier run',
    );
  });

  test('with --started-at, a newer report counts', () => {
    expect(gate(['a=fail'], ['--runner-exit', '1', '--started-at', past]).code).toBe(0);
  });

  test('with --started-at, an older report is rejected', () => {
    const flags = ['--runner-exit', '1', '--started-at', '2999-01-01T00:00:00Z'];
    const { code, stdout } = gate(['a=fail'], flags);
    expect(code).toBe(1);
    expect(stdout).toContain('is older than this test run');
  });

  test('without the result, it can only add red', () => {
    const failed = gate(['b=fail'], []);
    expect(failed.code).toBe(1);
    expect(failed.stdout).toContain('add --runner-exit so that quarantine can apply');
    expect(gate(['a=fail'], []).stdout).toContain("the runner's result was not given");
    const passed = gate(['a=pass'], []);
    expect(passed.code).toBe(0);
    expect(passed.stdout).toContain("no failures reported; the runner's result was not given");
  });

  test.each([
    [['--runner-exit', '0'], 0],
    [['--runner-exit', '1'], 1],
    [[], 3],
  ])('a rejected report with %j ends with %i', (flags, expected) => {
    const { cwd } = repository();
    write(cwd, { 'r.xml': '<testsuites><testsuite' });
    const { code, stdout } = cli(['gate', 'r.xml', ...flags], { cwd });
    expect(code).toBe(expected);
    expect(stdout).toContain('r.xml was rejected');
    expect(stdout).toContain('Quarantine does not apply');
  });

  test('one rejected report of two keeps quarantine out', () => {
    const { cwd, commit } = written(['a=fail']);
    write(cwd, { 's.xml': '<testsuites><testsuite' });
    const args = ['gate', 'r.xml', 's.xml', '--base', commit, '--runner-exit', '1'];
    const { code, stdout } = cli([...args, '--started-at', past], { cwd });
    expect(code).toBe(1);
    expect(stdout).toContain('s.xml was rejected');
  });

  test('one named report that is not there keeps quarantine out', () => {
    const { cwd, commit } = written(['a=fail']);
    const args = ['gate', 'r.xml', 'gone.xml', '--base', commit, '--runner-exit', '1'];
    const { code, stdout } = cli([...args, '--started-at', past], { cwd });
    expect(code).toBe(1);
    expect(stdout).toContain('no report matches gone.xml. Quarantine does not apply');
  });

  test('a pattern that matches no report keeps quarantine out', () => {
    const { cwd, commit } = written(['a=fail']);
    const args = ['gate', '*.xml', 'e2e/*.xml', '--base', commit, '--runner-exit', '1'];
    const { code, stdout } = cli([...args, '--started-at', past], { cwd });
    expect(code).toBe(1);
    expect(stdout).toContain('no report matches e2e/*.xml. Quarantine does not apply');
  });

  // The npm script for PowerShell takes a bare -- away, so the command arrives as reports.
  test('a command that lost its -- is not a pass', () => {
    const { cwd } = written(['a=pass']);
    const { code, stdout } = cli(['gate', 'r.xml', 'npm', 'test'], { cwd });
    expect(code).toBe(3);
    expect(stdout).toContain("no test command was run; in PowerShell write '--'");
  });
});

// `pkg/b` crashes before it writes its report, and `pkg/a` has one quarantined failure.
describe('a package of a monorepo that wrote no report', () => {
  const gate = (...reports: string[]) => {
    const { cwd, commit } = repository(quarantine(entry('a')));
    const command = [process.execPath, REPORT, 'pkg/a/junit.xml', '1', 'a=fail'];
    return cli(['gate', ...reports, '--base', commit, '--', ...command], { cwd });
  };

  test('stays red when each report is named', () => {
    const { code, stdout } = gate('pkg/a/junit.xml', 'pkg/b/junit.xml');
    expect(stdout).toContain('no report matches pkg/b/junit.xml. Quarantine does not apply');
    expect(code).toBe(1);
  });

  // The known gap of design 11.3: the count is what gives it away.
  test('turns green with a pattern, which says how many reports it read', () => {
    const { code, stdout } = gate('pkg/*/junit.xml');
    expect(stdout).toContain('Report files read: 1.');
    expect(code).toBe(0);
  });
});

// PowerShell shows the code of a crashed process as a negative number.
test('takes a negative --runner-exit as a separate word', () => {
  const { cwd } = written(['a=pass']);
  const { code, stdout } = cli(['gate', 'r.xml', '--runner-exit', '-1073741819'], { cwd });
  expect(stdout).toContain('flakeverdict gate: fail (exit 1)');
  expect(code).toBe(1);
});

// A signal can't be sent on Windows.
test.skipIf(process.platform === 'win32')('Ctrl+C ends gate with 130', async () => {
  const { cwd } = repository();
  write(cwd, {
    'hang.mjs':
      "import { writeFileSync } from 'node:fs'; writeFileSync('up', 'up'); setInterval(() => {}, 1000);",
  });
  const command = `"${process.execPath}" hang.mjs`;
  const child = spawn(process.execPath, [BUNDLE, 'gate', 'r.xml', '--', command], {
    cwd,
    env: environment({}),
    stdio: 'ignore',
  });
  while (!existsSync(join(cwd, 'up'))) await new Promise((next) => setTimeout(next, 100));
  child.kill('SIGINT');
  expect(await new Promise((done) => child.on('exit', done))).toBe(130);
});

test.each(['', '   '])('a command of only %j is a usage error', (command) => {
  const { cwd } = written(['a=pass']);
  const { code, stderr } = cli(['gate', 'r.xml', '--', command], { cwd });
  expect(code).toBe(2);
  expect(stderr).toContain('put the test command after --');
});

// Design 9.3: a part of a secret would not be masked.
test('a long message is cut at a space', () => {
  const { cwd, commit } = written(['a=pass']);
  const message = `${'word '.repeat(37)}token=ghp_0123456789abcdefghij`;
  const problem = `<testcase classname="Test suite failed to run" name=" Test execution failure: x"><failure message="${message}"/></testcase>`;
  write(cwd, { 'r.xml': `<testsuites><testsuite name="s">${problem}</testsuite></testsuites>` });
  const args = ['gate', 'r.xml', '--base', commit, '--dialect', 'jest', '--runner-exit', '1'];
  const { stdout } = cli(args, { cwd });
  expect(stdout).toContain('word word');
  expect(stdout).not.toContain('token=');
});

test('a reader that stops reading does not end gate before the tests', async () => {
  const { cwd, commit } = repository();
  // A --base that is not the event's makes gate write to stderr before it runs the tests.
  write(cwd, {
    'event.json': JSON.stringify({ pull_request: { base: { sha: commit } } }),
    'slow.mjs': 'setTimeout(() => process.exit(1), 1500);',
  });
  const command = `"${process.execPath}" slow.mjs`;
  const child = spawn(
    process.execPath,
    [BUNDLE, 'gate', 'r.xml', '--base', 'f'.repeat(40), '--', command],
    {
      cwd,
      env: environment({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_PATH: join(cwd, 'event.json') }),
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  child.stderr.destroy();
  child.stdout.resume();
  const code = await new Promise((done) => child.on('exit', done));
  expect(code).toBe(1);
});

describe('--fail-on-new-flaky', () => {
  const flags = ['--fail-on-new-flaky'];
  const files = {};

  test('turns a passed run with a new flaky test red', () => {
    const { code, stdout } = run(0, ['b=retry'], { files, flags });
    expect(stdout).toContain('new flaky test: s > c > b');
    expect(stdout).toContain('--fail-on-new-flaky is set');
    expect(code).toBe(1);
  });

  test('wins over quarantine', () => {
    expect(run(1, ['a=fail', 'b=retry'], { flags }).code).toBe(1);
  });

  test('leaves a quarantined test alone, and does nothing when not set', () => {
    expect(run(0, ['a=retry'], { flags }).code).toBe(0);
    expect(run(0, ['b=retry'], { files }).code).toBe(0);
  });
});

describe('an error of gate itself', () => {
  // `--out .` can not be written, after the runner's result is known.
  test.each([0, 1, 7])('ends with the exit code of the runner, %i', (exit) => {
    const { code, stderr } = run(exit, ['a=fail'], { flags: ['--out', '.'] });
    expect(stderr).toContain('flakeverdict failed');
    expect(stderr).toContain('Quarantine was not applied');
    expect(code).toBe(exit);
  });

  test.each(['256', '-1073741819'])('a runner exit of %s stays red', (exit) => {
    const { cwd } = written(['b=fail']);
    const args = ['gate', 'r.xml', `--runner-exit=${exit}`, '--out', '.'];
    expect(cli(args, { cwd }).code).toBe(1);
  });

  test('output that nobody reads does not turn red green', async () => {
    const { cwd } = written(['b=fail']);
    const child = spawn(process.execPath, [BUNDLE, 'gate', 'r.xml', '--runner-exit', '1'], { cwd });
    child.stdout.destroy();
    const code = await new Promise((done) => child.on('close', done));
    expect(code).toBe(1);
  });
});

test.each([
  ['no report pattern', ['--runner-exit', '1']],
  ['a command and --runner-exit', ['r.xml', '--runner-exit', '1', '--']],
  ['--started-at with a command', ['r.xml', '--started-at', '2020-01-01T00:00:00Z', '--']],
  ['a time without a zone', ['r.xml', '--runner-exit', '1', '--started-at', '2020-01-01T00:00']],
  ['an exit code that is no number', ['r.xml', '--runner-exit', 'failure']],
  ['an empty exit code', ['r.xml', '--runner-exit', '']],
  ['nothing after --', ['r.xml', '--']],
])('%s is a usage error, and nothing is run', (_, args) => {
  const cwd = folder();
  const last = args.at(-1) === '--' && args.length > 2;
  const command = last ? [process.execPath, '-e', 'require("fs").writeFileSync("ran", "")'] : [];
  expect(cli(['gate', ...args, ...command], { cwd }).code).toBe(2);
  expect(existsSync(join(cwd, 'ran'))).toBe(false);
});

describe('a report that counts more failures than it shows', () => {
  // `a` is quarantined, `b` passed, and the second failure is nowhere.
  const short = () => {
    const { cwd, commit } = written(['a=fail', 'b=pass']);
    const content = readFileSync(join(cwd, 'r.xml'), 'utf8');
    write(cwd, { 'r.xml': content.replace('name="s"', 'name="s" tests="3" failures="2"') });
    return { cwd, commit };
  };
  const gateWith = (exit: number) => {
    const { cwd, commit } = short();
    const past = '2000-01-01T00:00:00Z';
    const args = ['gate', 'r.xml', '--base', commit, `--runner-exit=${exit}`, '--started-at', past];
    return cli(args, { cwd });
  };

  test('stays red, and names the file and both numbers', () => {
    const { code, stdout } = gateWith(1);
    expect(code).toBe(1);
    expect(stdout).toContain('r.xml declares 2 failures and errors in the suite s and shows 1');
  });

  test('changes nothing for a passed run', () => {
    const { code, stdout } = gateWith(0);
    expect(code).toBe(0);
    expect(stdout).not.toContain('declares');
  });

  test('a failure that only the top of the report counts stays red too', () => {
    const { cwd, commit } = written(['a=fail', 'b=pass']);
    const content = readFileSync(join(cwd, 'r.xml'), 'utf8');
    write(cwd, { 'r.xml': `<testsuites tests="3" failures="2">${content}</testsuites>` });
    const past = '2000-01-01T00:00:00Z';
    const args = ['gate', 'r.xml', '--base', commit, '--runner-exit=1', '--started-at', past];
    const { code, stdout } = cli(args, { cwd });
    expect(code).toBe(1);
    expect(stdout).toContain('r.xml declares 2 failures and errors at its top and shows 1');
  });
});

describe('--fail-on-new-flaky without a quarantine that was read', () => {
  const flags = ['--fail-on-new-flaky'];

  test('a damaged quarantine file leaves a passed run green, with a warning', () => {
    const files = { [FILE]: 'not json' };
    const { code, stdout } = run(0, ['b=retry'], { files, flags });
    expect(code).toBe(0);
    expect(stdout).toContain('fail-on-new-flaky was not checked');
    expect(stdout).not.toContain('new flaky test');
  });

  test('without --base nothing failed to be read, so it works as before', () => {
    const { code, stdout } = run(0, ['b=retry'], { flags, base: false });
    expect(code).toBe(1);
    expect(stdout).toContain('new flaky test: s > c > b');
    expect(stdout).toContain('quarantine was not applied; add --base <commit>');
  });
});

test('a summary that can not list every quarantined failure says how many more there are', () => {
  const names = Array.from({ length: 102 }, (_, i) => `t${i}`);
  const { cwd, commit } = written(
    names.map((name) => `${name}=fail`),
    quarantine(...names.map((name) => entry(name))),
  );
  const summary = join(cwd, 'summary.md');
  const past = '2000-01-01T00:00:00Z';
  const args = ['gate', 'r.xml', '--base', commit, '--runner-exit=1', '--started-at', past];
  expect(cli(args, { cwd, env: { GITHUB_STEP_SUMMARY: summary } }).code).toBe(0);
  expect(readFileSync(summary, 'utf8')).toContain('- and 2 more');
});
