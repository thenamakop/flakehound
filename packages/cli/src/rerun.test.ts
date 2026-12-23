import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { keyOf, readHistory, readSettings, rerunBudget, shortId } from '@flakeverdict/core';
import { expect, test } from 'vitest';
import { BUNDLE, cli, FIXTURES, folder, VITEST } from './testing.js';

const quoted = (path: string): string => `"${path.replaceAll('\\', '/')}"`;
const seeded = (tests: string): string =>
  `node ${quoted(join(FIXTURES, 'seeded.mjs'))} "{runDir}/r.xml" {runIndex} ${tests}`;
const idOf = (name: string): string => shortId(keyOf({ suite: 's', classname: 'c', name }));

function rerun(tests: string, args: string[] = [], cwd = folder()) {
  const done = cli(
    ['rerun', '--cmd', seeded(tests), '--junit', '{runDir}/r.xml', '--format', 'json', ...args],
    { cwd },
  );
  return { ...done, summary: done.stdout ? JSON.parse(done.stdout) : null };
}

const records = (cwd: string) => {
  const read = readHistory(readFileSync(join(cwd, '.flakeverdict/rerun-history.jsonl'), 'utf8'));
  if (!('history' in read)) throw new Error(read.skipped);
  return read.history.records;
};

test('a Vitest test that fails on every third run is decided on run 3', () => {
  const cwd = folder();
  const command = `node ${quoted(VITEST)} run --root ${quoted(join(FIXTURES, 'vitest'))} --reporter=junit --outputFile="{runDir}/junit.xml"`;
  const { code, stdout } = cli(
    ['rerun', '--cmd', command, '--junit', '{runDir}/junit.xml', '--format', 'json'],
    { cwd },
  );
  expect(code).toBe(0);
  const summary = JSON.parse(stdout);
  expect(summary).toMatchObject({ runs: 3, stopped: 'decided' });
  expect(summary.tests).toMatchObject([{ state: 'flaky', failedOnRun: 3, passes: 2, failures: 1 }]);
  // Every run is in the history, as one call, local, and it shows the test as flaky.
  const all = records(cwd);
  expect(all.map((r) => [r.source, r.key.runAttempt])).toEqual([
    ['local', 1],
    ['local', 2],
    ['local', 3],
  ]);
  expect(new Set(all.map((r) => r.key.runId)).size).toBe(1);
  const report = cli(['analyze', '--history', '.flakeverdict/rerun-history.jsonl'], { cwd });
  expect(report.stdout).toContain('flaky  ');
});

test('a runner retry that passes is flaky on the first run', () => {
  const { code, summary } = rerun('a=retry');
  expect(code).toBe(0);
  expect(summary).toMatchObject({ runs: 1, tests: [{ state: 'flaky', failedOnRun: 1 }] });
});

test('each test is decided on its own, as design 5.5 says', () => {
  const { code, summary } = rerun('flaky=third ok=pass bad=fail', ['--assumed-rate', '0.1']);
  expect(code).toBe(0);
  // 29 runs would show a failure of a test that fails in 10% of them.
  expect(summary).toMatchObject({
    runs: 29,
    stopped: 'decided',
    tests: [
      { state: 'fails-every-time', failures: 14 },
      { state: 'flaky', failedOnRun: 3 },
      { state: 'not-reproduced', passes: 29, budget: 29 },
    ],
  });
});

test('--test selects by short id, and an unknown id is a usage error', () => {
  const { summary } = rerun('flaky=third ok=pass', ['--test', idOf('flaky')]);
  expect(summary).toMatchObject({ runs: 3, tests: [{ id: ['s', 'c', 'flaky'] }] });
  const unknown = rerun('a=pass', ['--test', '000000000000']);
  expect(unknown.code).toBe(2);
  expect(unknown.stderr).toContain('no test has the id 000000000000');
});

test('--max-runs stops with 4 and says what is open', () => {
  const cwd = folder();
  const { code, stdout } = cli(
    ['rerun', '--cmd', seeded('ok=pass'), '--junit', '{runDir}/r.xml', '--max-runs', '41'],
    { cwd },
  );
  expect(code).toBe(4);
  expect(stdout).toContain('0 tests decided, 1 undecided after 41 runs in ');
  expect(stdout).toContain(
    'no failure in 41 runs: fails less than 7.0% of the time here, at 95% confidence',
  );
  expect(stdout).toContain('  undecided: s > c > ok (');
  expect(stdout).toContain('to finish: 108 more runs, about ');
});

test('the budgets of design 5.5', () => {
  const settings = readSettings();
  expect([
    rerunBudget(3, 20, settings),
    rerunBudget(10, 100, settings),
    rerunBudget(4, 200, settings),
    rerunBudget(0, 0, settings),
  ]).toEqual([56, 53, 149, 149]);
});

test('a budget comes from the history of the test', () => {
  const cwd = folder();
  rerun('flaky=third', [], cwd);
  // 1 failure in 3 runs: a high failure rate, so few runs are needed to see it again.
  const { summary } = rerun('flaky=pass', [], cwd);
  expect(summary.tests[0].budget).toBeLessThan(149);
  expect(summary.stopped).toBe('decided');
});

test('a test that only fails gets 14 runs, whatever its budget', () => {
  const cwd = folder();
  rerun('bad=fail', ['--max-runs', '3'], cwd);
  // Three failures in history make the budget small.
  const { summary } = rerun('bad=fail', [], cwd);
  expect(summary.tests[0].budget).toBeLessThan(14);
  expect(summary).toMatchObject({
    runs: 14,
    stopped: 'decided',
    tests: [{ state: 'fails-every-time' }],
  });
});

test('after the first run, an estimate and what fits into --max-time', () => {
  const { stderr } = rerun('ok=pass', ['--assumed-rate', '0.0001', '--max-time', '3s']);
  expect(stderr).toMatch(/about .+ per run; the full budget of 29956 runs would take about /);
  expect(stderr).toMatch(/--max-time is 3 s, so about \d+ runs will fit/);
});

test('two results with one id are not judged, and that is said', () => {
  const all = rerun('a=pass a=fail b=pass', ['--assumed-rate', '0.5']);
  expect(all.summary).toMatchObject({ notJudged: [{ id: ['s', 'c', 'a'] }] });
  expect(all.code).toBe(0);
  const asked = rerun('a=pass a=fail', ['--test', idOf('a')]);
  expect(asked.code).toBe(4);
  expect(asked.summary).toMatchObject({ runs: 1, tests: [] });
});

const odd = (what: string): string =>
  `node ${quoted(join(FIXTURES, 'odd.mjs'))} ${what} "{runDir}/r.xml"`;

test('a process left behind does not cost the results', () => {
  const cwd = folder();
  const args = ['rerun', '--cmd', odd('linger'), '--junit', '{runDir}/r.xml', '--max-runs', '1'];
  const { code, stdout } = cli(args, { cwd });
  expect(code).toBe(4);
  expect(stdout).toContain('after 1 run in ');
  expect(records(cwd)).toHaveLength(1);
});

test('no run is started that is not expected to finish in time', () => {
  const cwd = folder();
  const args = ['rerun', '--cmd', odd('slow'), '--junit', '{runDir}/r.xml', '--max-time', '7.5s'];
  const { code, stdout } = cli([...args, '--format', 'json'], { cwd });
  expect(code).toBe(4);
  const summary = JSON.parse(stdout);
  expect(summary.stopped).toBe('max-time');
  // Every run that was started also finished.
  expect(records(cwd)).toHaveLength(summary.runs);
});

test('a run that is cut off counts for nothing, also when it wrote a report', () => {
  const cwd = folder();
  const args = ['rerun', '--cmd', odd('stuck'), '--junit', '{runDir}/r.xml'];
  const { code, stdout } = cli([...args, '--timeout', '2s', '--max-runs', '1'], { cwd });
  expect(code).toBe(4);
  expect(stdout).toContain('0 tests decided, 0 undecided after 1 run in ');
  expect(stdout).toContain('timed out: run 1');
  expect(() => records(cwd)).toThrow();
});

test('output that is shown is not cut in the middle of a word', () => {
  const { code, stderr } = cli(['rerun', '--cmd', odd('shout'), '--junit', 'r.xml']);
  expect(code).toBe(3);
  expect(stderr).toContain('end');
  expect(stderr).not.toContain('TOKEN');
});

test('a clock that is set back during a call does not damage the history', () => {
  const cwd = folder();
  const fault = 'data:text/javascript,let t=Date.now();Date.now=()=>t-=1000';
  const args = ['rerun', '--cmd', seeded('a=pass'), '--junit', '{runDir}/r.xml', '--max-runs', '2'];
  cli(args, { cwd, env: { NODE_OPTIONS: `--import="${fault}"` } });
  expect(records(cwd).map((r) => (r.jobDurationMs as number) >= 0)).toEqual([true, true]);
});

test('--max-time ends the call, and a run cut off by it counts for nothing', () => {
  const cwd = folder();
  const hang = `node ${quoted(join(FIXTURES, 'hang.mjs'))} ${quoted(cwd)}`;
  const { code, stdout } = cli(
    ['rerun', '--cmd', hang, '--junit', '{runDir}/r.xml', '--max-time', '2s'],
    { cwd },
  );
  expect(code).toBe(4);
  expect(stdout).toContain('after 1 run in ');
  expect(stdout).toContain('at --max-time');
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('--timeout ends the whole process tree of a run', () => {
  const cwd = folder();
  const hang = `node ${quoted(join(FIXTURES, 'hang.mjs'))} ${quoted(cwd)}`;
  const { code, stderr } = cli(
    ['rerun', '--cmd', hang, '--junit', '{runDir}/r.xml', '--timeout', '3s', '--max-runs', '1'],
    { cwd },
  );
  expect(code).toBe(4);
  expect(stderr).toContain('run 1 timed out');
  const pids = ['command', 'child'].map((role) =>
    Number(readFileSync(join(cwd, `${role}.pid`), 'utf8')),
  );
  expect(pids.filter(alive)).toEqual([]);
});

// A signal can't be sent on Windows; there, Ctrl+C is checked by hand.
test.skipIf(process.platform === 'win32')('Ctrl+C ends the process tree, with 130', async () => {
  const cwd = folder();
  const hang = `node ${quoted(join(FIXTURES, 'hang.mjs'))} ${quoted(cwd)}`;
  const child = spawn(
    process.execPath,
    [BUNDLE, 'rerun', '--cmd', hang, '--junit', '{runDir}/r.xml'],
    { cwd, stdio: 'ignore' },
  );
  const written = () => ['command', 'child'].map((role) => join(cwd, `${role}.pid`));
  while (!written().every((path) => existsSync(path) && readFileSync(path, 'utf8'))) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill('SIGINT');
  const code = await new Promise((resolve) => child.on('exit', resolve));
  expect(code).toBe(130);
  const pids = written().map((path) => Number(readFileSync(path, 'utf8')));
  await expect.poll(() => pids.filter(alive)).toEqual([]);
});

test('a command that can not start ends with 2, and one with no report with 3', () => {
  const none = cli(['rerun', '--cmd', 'no-such-command-zz', '--junit', 'r.xml']);
  expect(none.code).toBe(2);
  expect(none.stderr).toContain('the command could not be started');
  const silent = cli(['rerun', '--cmd', 'node -e 0', '--junit', 'r.xml']);
  expect(silent.code).toBe(3);
  expect(silent.stderr).toContain('run 1 wrote no report to r.xml');
});
