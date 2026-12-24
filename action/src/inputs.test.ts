// The inputs: what `action.yml` declares, what the code reads, and what is wrong with a value.
import { readFileSync } from 'node:fs';
import { UsageError } from '@flakeverdict/node';
import { describe, expect, test } from 'vitest';
import { readInputs } from './inputs.js';

const metadata = readFileSync(new URL('../../action.yml', import.meta.url), 'utf8');

/** The keys of one top-level map of `action.yml`. */
function declared(section: 'inputs' | 'outputs'): string[] {
  const body = new RegExp(`^${section}:\\n((?:  .*\\n|\\n)+)`, 'm').exec(metadata)?.[1] ?? '';
  return [...body.matchAll(/^ {2}([a-z-]+):$/gm)].map((match) => match[1] as string);
}

const env = (inputs: Record<string, string> = {}): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(inputs).map(([name, value]) => [`INPUT_${name.toUpperCase()}`, value]),
  );

test('the names that action.yml declares are the names that the code reads', () => {
  const read = new Set<string>();
  const recording = new Proxy(env(), {
    get: (target, key) => {
      if (typeof key === 'string' && key.startsWith('INPUT_')) read.add(key.slice(6).toLowerCase());
      return Reflect.get(target, key);
    },
  });
  readInputs(recording);
  expect([...read].sort()).toEqual(declared('inputs').sort());
});

test('action.yml declares the outputs', () => {
  expect(declared('outputs')).toEqual([
    'failed-tests',
    'flaky-tests',
    'suspect-tests',
    'broken-tests',
    'history',
    'gate-result',
  ]);
});

test('the runner reads an expression only where a default has one', () => {
  // Anywhere else in action.yml the runner may refuse to load the action.
  const lines = metadata.split('\n').filter((line) => line.includes('${{'));
  expect(lines.filter((line) => !/^ {4}default: /.test(line))).toEqual([]);
  expect(metadata).toMatch(/default: \$\{\{ job\.check_run_id \}\} \$\{\{ job\.status \}\}\n/);
  expect(metadata).toMatch(/default: \$\{\{ github\.token \}\}\n/);
  expect(/^ {2}fail-on-new-flaky:\n(?: {4}.*\n)*? {4}default: "false"$/m.test(metadata)).toBe(true);
});

test('the example of gate judges the outcome of the test step, before it reports', () => {
  const example = readFileSync(new URL('../../docs/examples/gate.yml', import.meta.url), 'utf8');
  const step = /- id: (\w+)\n\s+continue-on-error: true/.exec(example)?.[1];
  expect(example).toContain(`test-outcome: \${{ steps.${step}.outcome }}`);
  // The report step must not run first: the job would still look passed to it.
  expect(example.match(/uses: thenamakop\/flakeverdict/g)).toHaveLength(2);
  expect(example.indexOf('mode: gate')).toBeLessThan(example.lastIndexOf('uses: thenamakop'));
});

test('the defaults', () => {
  expect(readInputs(env())).toMatchObject({
    mode: 'full',
    reports: [],
    retentionDays: 14,
    historyMaxBytes: 15_000_000,
    comment: true,
    failOnNewFlaky: false,
    job: { checkRunId: null, status: null },
  });
});

test('reports are one file or pattern per line', () => {
  const inputs = readInputs(env({ reports: ' a/*.xml \n\n b c.xml\r\n' }));
  expect(inputs.reports).toEqual(['a/*.xml', 'b c.xml']);
});

describe('job-context', () => {
  test.each([
    ['123 success', { checkRunId: 123, status: 'success' }],
    ['123 failure', { checkRunId: 123, status: 'failure' }],
    [' cancelled', { checkRunId: null, status: 'cancelled' }],
    ['123 ', { checkRunId: 123, status: null }],
    // A runner that does not know a property leaves it empty; anything else is not used.
    ['', { checkRunId: null, status: null }],
    ['{"status":"success"}', { checkRunId: null, status: null }],
    ['12x success', { checkRunId: null, status: null }],
  ])('%j', (text, job) => {
    expect(readInputs(env({ 'job-context': text })).job).toEqual(job);
  });
});

test.each([
  ['mode', 'gat'],
  ['dialect', 'mocha'],
  ['max-tests', '0'],
  ['retention-days', '1.5'],
  ['history-max-size', 'big'],
  ['comment', 'yes'],
  ['fail-on-new-flaky', '1'],
  ['test-exit-code', 'one'],
])('a wrong value of %s is an error that names it', (name, value) => {
  const read = () => readInputs(env({ [name]: value }));
  expect(read).toThrow(UsageError);
  expect(read).toThrow(`input ${name} must be`);
});
