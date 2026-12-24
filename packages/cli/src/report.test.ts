import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { cli, folder, write } from './testing.js';

const HISTORY = fileURLToPath(
  new URL('../test/e2e-fixtures/action-history.ndjson', import.meta.url),
);
const FAILING =
  '<testsuite name="shop"><testcase classname="cart.test.ts" name="pays"><failure message="password is hunter2"/></testcase></testsuite>';

/** A folder with a history that the Action wrote, as downloaded from an artifact. */
function downloaded(): string {
  const cwd = folder();
  copyFileSync(HISTORY, join(cwd, 'history.ndjson'));
  return cwd;
}
const read = (cwd: string, path: string) => readFileSync(join(cwd, path), 'utf8');

test('a history alone makes a report, and is left as it was', () => {
  const cwd = downloaded();
  const done = cli(['report', '--html', 'out.html', '--history', 'history.ndjson'], { cwd });
  expect([done.code, done.stderr]).toEqual([0, '']);
  const html = read(cwd, 'out.html');
  expect(html).toContain('shop > cart.test.ts > pays'.replaceAll('>', '\\u003e'));
  expect(html).toContain('"timeline":"');
  expect(read(cwd, 'history.ndjson')).toBe(readFileSync(HISTORY, 'utf8'));
});

test('reports are judged against the history, and not added to it', () => {
  const cwd = downloaded();
  write(cwd, { 'junit.xml': FAILING });
  const done = cli(['report', 'junit.xml', '--html', 'out.html', '--history', 'history.ndjson'], {
    cwd,
  });
  expect(done.code).toBe(0);
  const html = read(cwd, 'out.html');
  expect(html).toContain('hunter2');
  expect(html).toContain("don't publish this file");
  expect(read(cwd, 'history.ndjson')).toBe(readFileSync(HISTORY, 'utf8'));
});

test('--no-messages leaves out the failure text and the banner', () => {
  const cwd = downloaded();
  write(cwd, { 'junit.xml': FAILING });
  const done = cli(['report', 'junit.xml', '--html', 'out.html', '--no-messages'], { cwd });
  expect(done.code).toBe(0);
  expect(read(cwd, 'out.html')).not.toContain('hunter2');
  expect(read(cwd, 'out.html')).not.toContain('publish this file');
});

test.each([
  [['report'], 'give --html'],
  [['report', 'junit.xml'], 'give --html'],
  [['report', '--html', 'out.html'], 'give report files, or --history'],
])('%j is a wrong use: 2', (args, said) => {
  const done = cli(args);
  expect(done.code).toBe(2);
  expect(done.stderr).toContain(said);
});

test('a damaged quarantine file: the report is written and says so, and 3', () => {
  const cwd = downloaded();
  write(cwd, { '.flakeverdict/quarantine.json': '{' });
  const done = cli(['report', '--html', 'out.html', '--history', 'history.ndjson'], { cwd });
  expect(done.code).toBe(3);
  expect(done.stderr).toContain('quarantine.json');
  expect(read(cwd, 'out.html')).toContain('quarantine.json');
});

test('lists what is quarantined', () => {
  const cwd = downloaded();
  const entry = {
    id: ['shop', 'cart.test.ts', 'pays'],
    reason: 'slow gateway',
    owner: 'ana',
    addedAt: '2026-01-01',
    expiresAt: '2026-02-01',
  };
  write(cwd, {
    '.flakeverdict/quarantine.json': JSON.stringify({ version: 1, entries: [entry] }),
  });
  cli(['report', '--html', 'out.html', '--history', 'history.ndjson'], { cwd });
  expect(read(cwd, 'out.html')).toContain('expired on 2026-02-01');
});

test('a report file that does not exist: 3', () => {
  const cwd = downloaded();
  const done = cli(['report', 'gone.xml', '--html', 'out.html'], { cwd });
  expect(done.code).toBe(3);
  expect(existsSync(join(cwd, 'out.html'))).toBe(false);
});

test.each([['history.ndjson'], ['./junit.xml']])(
  '--html never writes over an input: %s',
  (target) => {
    const cwd = downloaded();
    write(cwd, { 'junit.xml': FAILING });
    const done = cli(['report', 'junit.xml', '--html', target, '--history', 'history.ndjson'], {
      cwd,
    });
    expect(done.code).toBe(2);
    expect(read(cwd, 'junit.xml')).toBe(FAILING);
    expect(read(cwd, 'history.ndjson')).toBe(readFileSync(HISTORY, 'utf8'));
  },
);

test('--html does not write over what people keep in .flakeverdict', () => {
  const cwd = folder();
  write(cwd, {
    'junit.xml': '<testsuite name="s"><testcase classname="c" name="adds"/></testsuite>',
    '.flakeverdict/quarantine.json': '{"version":1,"entries":[]}',
  });
  const done = cli(['report', 'junit.xml', '--html', '.flakeverdict/quarantine.json'], { cwd });
  expect(done.code).toBe(2);
  expect(readFileSync(join(cwd, '.flakeverdict/quarantine.json'), 'utf8')).toContain('entries');
});
