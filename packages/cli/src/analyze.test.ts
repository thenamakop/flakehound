import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readHistory } from '@flakeverdict/core';
import { describe, expect, test } from 'vitest';
import { cli, environment, folder, REPORTS } from './testing.js';

const passing = `<testsuites><testsuite name="s"><testcase classname="c" name="a"/></testsuite></testsuites>`;
const failing = (name: string) =>
  `<testsuites><testsuite name="s"><testcase classname="c" name="${name}"><failure type="Error" message="expected 1 to be 2"/></testcase></testsuite></testsuites>`;

function project(files: Record<string, string>): string {
  const cwd = folder();
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(cwd, name, '..'), { recursive: true });
    writeFileSync(join(cwd, name), content);
  }
  return cwd;
}

const records = (path: string) => {
  const read = readHistory(readFileSync(path, 'utf8'));
  if (!('history' in read)) throw new Error(read.skipped);
  return read.history.records;
};

test.each(['vitest', 'jest', 'pytest', 'nextest', 'go', 'surefire', 'playwright'])(
  'a real %s report goes through analyze',
  (runner) => {
    const { code, stdout } = cli(['analyze', `${REPORTS}/${runner}/*.xml`, '--format', 'json']);
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ schemaVersion: 1 });
  },
);

test('on the first day, failures are grouped and a retry is definitive evidence', () => {
  const cwd = project({
    'a.xml': failing('a'),
    'b.xml': failing('b'),
    'c.xml': `<testsuites><testsuite name="s"><testcase classname="c" name="r"><flakyFailure type="Error" message="boom"/></testcase></testsuite></testsuites>`,
  });
  const report = JSON.parse(cli(['analyze', '*.xml', '--format', 'json'], { cwd }).stdout);
  expect(report.failureGroups).toMatchObject([{ tests: { length: 2 } }]);
  expect(report.failures).toContainEqual(
    expect.objectContaining({ id: '["s","c","r"]', verdict: 'flaky-on-this-commit' }),
  );
  const table = cli(['analyze', '*.xml'], { cwd }).stdout;
  expect(table).toContain('2 tests failed with the same error');
  expect(table).toContain('| Error: expected 1 to be 2');
  // The test that only passed on a retry is not counted as a failure of the run.
  expect(table).toContain('these reports: 3 tests, 2 failed, 0 skipped');
});

test('tests that only pass are counted and not listed', () => {
  const xml = failing('a').replace(
    '</testsuite>',
    '<testcase classname="c" name="quiet-one"/></testsuite>',
  );
  const cwd = project({ 'a.xml': xml });
  for (const format of ['table', 'md']) {
    const { stdout } = cli(['analyze', 'a.xml', '--format', format], { cwd });
    expect(stdout).toContain('these reports: 2 tests, 1 failed, 0 skipped');
    expect(stdout).not.toContain('quiet-one');
  }
});

test('the same input gives the same bytes, and counts once in the history', () => {
  const cwd = project({ 'a.xml': failing('a') });
  const once = () => cli(['analyze', 'a.xml', '--history', 'h.jsonl', '--format', 'json'], { cwd });
  const [first, second] = [once(), once()];
  expect(second.stdout).toBe(first.stdout);
  expect(records(join(cwd, 'h.jsonl'))).toHaveLength(1);
  // A history alone is enough, and nothing is added to it.
  const alone = cli(['analyze', '--history', 'h.jsonl'], { cwd });
  expect(alone).toMatchObject({ code: 0 });
  expect(alone.stdout).toContain('history: 1 run,');
  expect(records(join(cwd, 'h.jsonl'))).toHaveLength(1);
});

test('--sha and --dialect are used', () => {
  const cwd = project({ 'a.xml': passing });
  const args = [
    'analyze',
    'a.xml',
    '--history',
    'h.jsonl',
    '--sha',
    'ABCDEF1',
    '--dialect',
    'jest',
  ];
  expect(cli(args, { cwd }).stdout).not.toContain('runner not recognized');
  expect(records(join(cwd, 'h.jsonl'))[0]?.commit).toEqual({ sha: 'abcdef1', from: 'flag' });
  expect(cli(['analyze', 'a.xml'], { cwd }).stdout).toContain('runner not recognized');
});

describe('the rows of design 11.4', () => {
  test('no report: 3, with the pattern', () => {
    const none = cli(['analyze', 'reports/*.xml']);
    expect(none.code).toBe(3);
    expect(none.stderr).toContain('no test results found: nothing matches reports/*.xml');
    const empty = project({ 'e.xml': '<testsuites/>' });
    expect(cli(['analyze', 'e.xml'], { cwd: empty })).toMatchObject({ code: 3 });
  });

  test('a named file that is missing: 3, and the run is not stored', () => {
    const cwd = project({ 'a.xml': failing('a') });
    const args = ['analyze', 'a.xml', 'gone.xml', '--history', 'h.jsonl'];
    const { code, stdout, stderr } = cli(args, { cwd });
    expect(code).toBe(3);
    expect(stderr).toContain('no such file: gone.xml');
    expect(stdout).toContain('s > c > a');
    expect(() => readFileSync(join(cwd, 'h.jsonl'))).toThrow();
  });

  test('a damaged report: 3, and the other files are still used', () => {
    const cwd = project({ 'a.xml': failing('a'), 'bad.xml': '<testsuites><testsuite' });
    const { code, stdout, stderr } = cli(['analyze', '*.xml', '--history', 'h.jsonl'], { cwd });
    expect(code).toBe(3);
    expect(stderr).toMatch(/bad\.xml:\d+:\d+: /);
    expect(stdout).toContain('s > c > a');
    // A run with a report that was not read says nothing about its tests.
    expect(records(join(cwd, 'h.jsonl'))[0]?.tests).toEqual({
      kind: 'none',
      reason: 'unreadable-report',
    });
  });

  test('too many tests: 3, naming the limit', () => {
    const cwd = project({
      'a.xml': failing('a').replace('</testsuite>', '<testcase name="b"/></testsuite>'),
    });
    const { code, stderr } = cli(['analyze', 'a.xml', '--max-tests', '1'], { cwd });
    expect(code).toBe(3);
    expect(stderr).toContain('a.xml has more than 1 tests, so it was rejected');
    expect(stderr).toContain('split the job or raise max-tests');
  });

  test('ambiguous ids: a count and the source files', () => {
    const cwd = project({ 'a.xml': failing('a'), 'b.xml': passing });
    const { code, stdout } = cli(['analyze', '*.xml'], { cwd });
    expect(code).toBe(0);
    expect(stdout).toContain('ambiguous identity, 2 results share this id');
  });

  test('unstable names: a suggested pattern', () => {
    const cwd = project({});
    let last = '';
    for (let run = 0; run < 5; run++) {
      const xml = passing.replace('name="a"', `name="order ${1_734_870_000 + run} is saved"`);
      writeFileSync(join(cwd, 'a.xml'), xml);
      last = cli(['analyze', 'a.xml', '--history', 'h.jsonl'], { cwd }).stdout;
    }
    expect(last).toContain('unstable name: s > c > order <n> is saved (5 ids)');
    expect(last).toContain('add to identity.normalize:');
  });

  test('illegal characters: replaced, counted, 0', () => {
    const cwd = project({ 'a.xml': passing.replace('name="a"', 'name="a\u0001"') });
    const { code, stdout } = cli(['analyze', 'a.xml'], { cwd });
    expect(code).toBe(0);
    expect(stdout).toContain('a.xml: 1 illegal characters were replaced');
  });

  test('a contradictory encoding: 3, and the other files are still used', () => {
    const declared = `<?xml version="1.0" encoding="ISO-8859-1"?>${passing}`;
    const cwd = project({ 'a.xml': failing('a'), 'bom.xml': `\ufeff${declared}` });
    const { code, stdout, stderr } = cli(['analyze', '*.xml'], { cwd });
    expect(code).toBe(3);
    expect(stderr).toContain('but its XML declaration says ISO-8859-1');
    expect(stdout).toContain('s > c > a');
  });

  test('matrix jobs that look the same: the warning, 0', () => {
    const cwd = project({ 'a.xml': passing });
    const add = (name: string) => {
      writeFileSync(join(cwd, 'a.xml'), passing.replace('name="a"', `name="${name}"`));
      cli(['analyze', 'a.xml', '--history', 'h.jsonl'], { cwd });
    };
    add('a');
    add('b');
    const path = join(cwd, 'h.jsonl');
    const [first, second] = records(path).map((r) => r.key.runId) as [string, string];
    // Two result sets under one run, attempt and job, as two matrix jobs would send them.
    const content = readFileSync(path, 'utf8');
    writeFileSync(path, content.replaceAll(`"runId":"${second}"`, `"runId":"${first}"`));
    const { code, stdout } = cli(['analyze', '--history', 'h.jsonl'], { cwd });
    expect(code).toBe(0);
    expect(stdout).toContain('2 result sets from job');
    // biome-ignore lint/suspicious/noTemplateCurlyInString: GitHub expression syntax, shown as written
    expect(stdout).toContain('environment: ${{ toJSON(matrix) }}');
  });

  test('not enough runs: how many passes there are and how many it takes', () => {
    const cwd = project({});
    for (const [sha, report] of [
      ['aaaaaaa', failing('a')],
      ['bbbbbbb', passing],
      ['ccccccc', passing],
    ] as const) {
      writeFileSync(join(cwd, 'a.xml'), report);
      cli(['analyze', 'a.xml', '--history', 'h.jsonl', '--sha', sha], { cwd });
    }
    const { code, stdout } = cli(['analyze', '--history', 'h.jsonl'], { cwd });
    expect(code).toBe(0);
    expect(stdout).toContain('2 passes in a row so far, 149 needed');
  });

  test('an unsettled mass failure: a break or an outage, 0', () => {
    const cases = Array.from(
      { length: 10 },
      (_, i) =>
        `<testcase classname="c" name="t${i}"><failure message="connect refused"/></testcase>`,
    ).join('');
    const cwd = project({
      'a.xml': `<testsuites><testsuite name="s">${cases}</testsuite></testsuites>`,
    });
    const { code, stdout } = cli(['analyze', 'a.xml'], { cwd });
    expect(code).toBe(0);
    expect(stdout).toContain('a real break or an outage; re-run to tell');
  });

  test('an invalid config: 3, the reason, and nothing added to history', () => {
    const cwd = project({
      'a.xml': passing,
      '.flakeverdict/config.json': JSON.stringify({
        identity: {
          aliases: [
            { from: ['s', 'c', 'a'], to: ['s', 'c', 'b'] },
            { from: ['s', 'c', 'b'], to: ['s', 'c', 'a'] },
          ],
        },
      }),
    });
    const { code, stderr } = cli(['analyze', 'a.xml', '--history', 'h.jsonl'], { cwd });
    expect(code).toBe(3);
    expect(stderr).toContain('.flakeverdict/config.json: aliases form a loop');
    expect(() => readFileSync(join(cwd, 'h.jsonl'))).toThrow();
  });
});

test('a history that can not be read is not overwritten', () => {
  const cwd = project({ 'a.xml': passing, 'h.jsonl': 'not a history\n' });
  const { code, stdout } = cli(['analyze', 'a.xml', '--history', 'h.jsonl'], { cwd });
  expect(code).toBe(0);
  expect(stdout).toContain('history not used:');
  expect(readFileSync(join(cwd, 'h.jsonl'), 'utf8')).toBe('not a history\n');
});

test('an --out that can not be written is wrong use: 2', () => {
  const cwd = project({ 'a.xml': passing });
  const { code, stderr } = cli(['analyze', 'a.xml', '--out', 'no/such/folder.txt'], { cwd });
  expect(code).toBe(2);
  expect(stderr).toContain('could not write no/such/folder.txt');
});

test('an error of flakeverdict itself ends with 5, not with 1', () => {
  const cwd = project({ 'a.xml': passing });
  // A fault put into the process, because no input is known to cause one.
  const fault = "data:text/javascript,JSON.stringify=()=>{throw new Error('boom')}";
  const env = { NODE_OPTIONS: `--import="${fault}"` };
  const { code, stderr } = cli(['analyze', 'a.xml'], { cwd, env });
  expect(code).toBe(5);
  expect(stderr).toContain('flakeverdict itself failed:');
});

// Windows looks for a program in the working folder before PATH.
test
  .skipIf(process.platform !== 'win32')
  .each([
    [['analyze', 'a.xml']],
    [['gate', 'a.xml', '--runner-exit', '0', '--base', 'f'.repeat(40)]],
    [['quarantine', 'list']],
    [['doctor', 'a.xml']],
  ])('a git.exe in the project is not run by %j', (args) => {
  // The planted program is a copy of Node. It leaves a mark however it is called.
  const mark =
    "if (/git\\.exe$/i.test(process.execPath)) require('node:fs').writeFileSync('ran.txt', 'ran');";
  const cwd = project({ 'a.xml': passing, 'mark.cjs': mark });
  copyFileSync(process.execPath, join(cwd, 'git.exe'));
  const env = {
    NoDefaultCurrentDirectoryInExePath: undefined,
    NODE_OPTIONS: `--require="${join(cwd, 'mark.cjs').replaceAll('\\', '/')}"`,
  };
  // First, that the planted program would run: without this, the test could never fail.
  const control = "require('node:child_process').execFileSync('git', ['-c', 'a.b=c'])";
  spawnSync(process.execPath, ['-e', control], { cwd, env: environment(env), stdio: 'ignore' });
  expect(existsSync(join(cwd, 'ran.txt'))).toBe(true);
  rmSync(join(cwd, 'ran.txt'));

  expect(cli(args, { cwd, env })).toMatchObject({ code: 0 });
  expect(existsSync(join(cwd, 'ran.txt'))).toBe(false);
});

test('report --html is for a later version: 2', () => {
  const { code, stderr } = cli(['report', '--html', 'out.html']);
  expect(code).toBe(2);
  expect(stderr).toContain('available in a later version');
});

test('no name reaches a CI log as a command or with control characters', () => {
  const name = '&#10;::error::fake&#x9;##[error]x&#x202E;';
  const cwd = project({ 'a.xml': failing(name) });
  const env = { GITHUB_ACTIONS: 'true' };
  const { stdout } = cli(['analyze', 'a.xml'], { cwd, env });
  const [, token] = /^::stop-commands::([0-9a-f-]{36})\n/.exec(stdout) ?? [];
  expect(token).toBeDefined();
  expect(stdout.endsWith(`::${token}::\n`)).toBe(true);
  expect(stdout).toContain('<U+202E>');
  expect(stdout).not.toContain('\u202e');
  // JSON stays JSON, for a program to read.
  const json = cli(['analyze', 'a.xml', '--format', 'json'], { cwd, env }).stdout;
  expect(json).not.toContain('##[');
  expect(JSON.parse(json).failures).toHaveLength(1);
});
