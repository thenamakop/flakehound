import { describe, expect, test } from 'vitest';
import type { Failure } from '../ingest/model.js';
import { find, parse, parseFixture, suite } from '../ingest/testing.js';
import {
  fingerprint,
  fingerprintText,
  groupByFingerprint,
  LINE_PATTERNS,
  RULES,
  sameFailure,
} from './fingerprint.js';

const failure = (message: string, body = '', type = ''): Failure => ({ type, message, body });
const text = (message: string, body = '') => fingerprintText(failure(message, body));
const print = (message: string, body = '') => fingerprint(failure(message, body));

describe('the examples of design 7.2', () => {
  test.each([
    [
      'Timed out after 5003ms waiting for http://localhost:41237/cart',
      'Timed out after <n> waiting for http://localhost:<n>/cart',
    ],
    ['cart_test.go:42: got 3, want 4', 'cart_test.go:<line>: got 3, want 4'],
    ['expected 1180.00 to equal 1100.00', 'expected 1180.00 to equal 1100.00'],
    ['cannot open C:\\Users\\ci\\work\\shop\\data\\a.json', 'cannot open <path>/a.json'],
    ['bad object ffac537e6cbbf934b08745a378932722df287a53', 'bad object <hex>'],
  ])('%s', (message, expected) => {
    expect(text(message)).toBe(expected);
  });

  test.each([
    ['plain', 'expected 500 to be 200'],
    ['raw ESC', 'expected \u001b[31m500\u001b[39m to be \u001b[32m200\u001b[39m'],
    ['replaced ESC', 'expected \ufffd[31m500\ufffd[39m to be \ufffd[32m200\ufffd[39m'],
    ['as pytest writes it', 'expected #x1B[31m500#x1B[39m to be #x1B[32m200#x1B[39m'],
  ])('colors do not change the fingerprint: %s', (_case, message) => {
    expect(text(message)).toBe('expected 500 to be 200');
    expect(print(message)).toBe('b27a7e42ca964b09');
  });

  test('different short numbers are different failures', () => {
    expect(print('expected 404 to be 200')).not.toBe(print('expected 500 to be 200'));
  });
});

describe('text that only looks like a path or a number', () => {
  test.each([
    ['got status.code:200', 'got status.code:404'],
    ['error TS2304: not found', 'error TS2322: not found'],
    ['E11000 duplicate key', 'E13000 duplicate key'],
    ['Expected pattern: /admin/', 'Expected pattern: /guest/'],
    ['GET /users/ returned 404', 'GET /orders/ returned 404'],
  ])('%s is not %s', (one, two) => {
    expect(print(one)).not.toBe(print(two));
  });

  test.each([
    ['file:///home/runner/work/shop/shop/src/a.js', 'src/a.js'],
    ['file:///home/other/place/a.js', '<path>/a.js'],
    ['file:///C:/Users/ci/place/a.js', '<path>/a.js'],
  ])('a file address is read as its path: %s', (address, expected) => {
    const failed = failure(`cannot find ${address}`);
    expect(fingerprintText(failed, { checkoutDir: '/home/runner/work/shop/shop' })).toBe(
      `cannot find ${expected}`,
    );
  });

  test('a test named like a directory does not stop the path rules', () => {
    const failed = failure('cannot open /tmp/abc123/x');
    expect(fingerprintText(failed, { testName: 'tmp' })).toBe(fingerprintText(failed));
  });
});

describe('text that differs only in what a fingerprint ignores', () => {
  const uuid = '3f2b8c1e-9a4d-4f0e-8b2a-1c3d5e7f9a0b';

  test.each([
    ['Cart.groovy:41: no total', 'Cart.groovy:42: no total'],
    ['in cart.cxx:7', 'in cart.cxx:9'],
    ['user1734950000123 not found', 'user1734950999999 not found'],
    [`cannot open /home/alice/${uuid}.json`, `cannot open /home/bob/${uuid}.json`],
    [`cannot open /home/alice/${uuid}`, `cannot open /home/bob/${uuid}`],
  ])('%s is %s', (one, two) => {
    expect(print(one)).toBe(print(two));
  });

  test('the name of a test is replaced before its subtests too', () => {
    const failed = failure('TestCart/empty failed');
    expect(fingerprintText(failed, { testName: 'TestCart' })).toBe('<test>/empty failed');
  });
});

describe('the other rules', () => {
  test.each([
    ['id 3f2b8c1e-9a4d-4f0e-8b2a-1c3d5e7f9a0b', 'id <uuid>'],
    ['at 2026-12-23T11:05:07.123Z and 2026-12-23 11:05:07', 'at <time> and <time>'],
    ['finished 11:05:07', 'finished <time>'],
    ['open /tmp/abc123/x.db failed', 'open <tmp> failed'],
    ['open C:\\Users\\a\\AppData\\Local\\Temp\\x1\\y.db', 'open <tmp>'],
    ['pointer 0x7ffd1a', 'pointer <addr>'],
    ['cannot read /home/ci/work/shop/data/a.json', 'cannot read <path>/a.json'],
    ['see https://example.com/a/b', 'see https://example.com/a/b'],
    ['panicked in src/lib.rs:14:9', 'panicked in src/lib.rs:<line>'],
    ['used 512 MB in 3 s after 12 tries, port 8080.', 'used <n> in <n> after 12 tries, port <n>.'],
  ])('%s', (message, expected) => {
    expect(text(message)).toBe(expected);
  });

  test('the checkout directory is removed, so two machines agree', () => {
    const at = (checkoutDir: string, message: string) =>
      fingerprintText(failure(message), { checkoutDir });
    expect(at('/home/a/work', 'missing /home/a/work/src/cart.ts')).toBe('missing src/cart.ts');
    expect(at('C:\\w\\shop', 'missing C:\\w\\shop\\src\\cart.ts')).toBe('missing src\\cart.ts');
    // Only at the start of a path.
    expect(at('/work', 'missing /home/work/x.ts')).toBe('missing <path>/x.ts');
  });

  test('the own name of a test becomes <test>, as a whole word only', () => {
    const as = (testName: string) =>
      fingerprintText(failure(`${testName} failed: load_cartridge`), { testName });
    expect(as('load_cart')).toBe('<test> failed: load_cartridge');
    expect(as('adds 2 items (fast)')).toBe('<test> failed: load_cartridge');
  });
});

describe('which text is used', () => {
  test('the type comes first when there is one', () => {
    expect(fingerprintText(failure('boom', '', 'TypeError'))).toBe('TypeError\nboom');
  });

  test('the body replaces an empty message and the fixed word of gotestsum', () => {
    const body =
      '=== RUN   TestTotal\n    cart_test.go:7: total = 2, want 3\n--- FAIL: TestTotal (0.00s)\n';
    expect(text('Failed', body)).toBe('cart_test.go:<line>: total = 2, want 3');
    expect(text('', body)).toBe('cart_test.go:<line>: total = 2, want 3');
  });

  test.each([
    ['JavaScript', 'boom\n    at Object.toBe (/tmp/p/a.test.js:3:49)\nmore'],
    ['Java', 'boom\n\tat example.CartTest.x(CartTest.java:18)\nmore'],
    ['Vitest', 'boom\n ❯ a.test.js:2:58\nmore'],
    ['Python', 'boom\n  File "a.py", line 3, in f\nmore'],
    ['Go', 'boom\ngoroutine 8 [running]:\nmore'],
    ['Rust', 'boom\nstack backtrace:\nmore'],
  ])('it stops at the first stack frame of %s', (_runner, body) => {
    expect(text('', body)).toBe('boom');
  });

  test.each(['at least 3 items expected', 'at most 3 items expected (got 4)'])(
    'a line that only starts with "at" is not a stack frame: %s',
    (message) => {
      expect(text(message)).toBe(message);
    },
  );

  test('it takes at most 10 lines, without the empty ones', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
    expect(text(lines.join('\n\n'))).toBe(lines.slice(0, 10).join('\n'));
  });

  test('only the first 4,096 characters count', () => {
    const long = 'x'.repeat(4096);
    expect(fingerprint(failure('', `${long}y`))).toBe(fingerprint(failure('', long)));
    expect(fingerprint(failure('', `y${long}`))).not.toBe(fingerprint(failure('', long)));
  });

  test.each([
    ['', ''],
    ['AssertionError', 'Failed'],
  ])('a job over its text budget gives the same fingerprint (%s %s)', async (type, message) => {
    const xml = suite(
      `<testcase name="t"><failure type="${type}" message="${message}">\n\n    ${'ab '.repeat(3000)}</failure></testcase>`,
    );
    const read = async (maxTotalTextLength: number) => {
      const t = find(await parse(xml, { limits: { maxTotalTextLength } }), 't');
      const [attempt] = t.kind === 'single' ? t.attempts : [];
      if (!attempt || !('failure' in attempt)) throw new Error('no failure');
      return attempt.failure;
    };
    const full = await read(1_000_000);
    const cut = await read(0);
    expect(cut.body.length).toBeLessThan(full.body.length);
    expect(fingerprint(cut)).toBe(fingerprint(full));
  });
});

describe('failures that never match', () => {
  test.each([
    ['nothing at all', failure('')],
    ['only a type', failure('', '', 'AssertionError')],
    ['only a stack', failure('', 'Traceback (most recent call last):\n  File "a.py", line 3')],
    ['the fixed word alone', failure('Failed')],
  ])('a failure with %s has no fingerprint', (_case, value) => {
    expect(fingerprint(value)).toBeNull();
  });

  test('no fingerprint and other rules are unknown, never the same', () => {
    const one = { fingerprint: 'b27a7e42ca964b09', rules: 1 };
    expect(sameFailure(one, { ...one })).toBe(true);
    expect(sameFailure(one, { ...one, rules: 2 })).toBe(false);
    expect(sameFailure({ fingerprint: null, rules: 1 }, { fingerprint: null, rules: 1 })).toBe(
      false,
    );
  });
});

describe('the thread number of a Rust panic', () => {
  test('the three attempts of one nextest test get one fingerprint', async () => {
    const job = await parseFixture('nextest/main.xml');
    const t = find(job, 'tests::wrong_total');
    const attempts = t.kind === 'single' ? t.attempts : [];
    const prints = (keepThreadIds: boolean) =>
      new Set(
        attempts.map((a) => ('failure' in a ? fingerprint(a.failure, { keepThreadIds }) : null)),
      );
    expect(attempts).toHaveLength(3);
    expect(prints(false).size).toBe(1);
    expect(prints(true).size).toBe(3);
  });
});

test('failures with one fingerprint form a group, and single ones do not', () => {
  const groups = groupByFingerprint([
    { test: 'a', fingerprint: 'f1' },
    { test: 'b', fingerprint: 'f2' },
    { test: 'c', fingerprint: 'f1' },
    { test: 'd', fingerprint: null },
    { test: 'e', fingerprint: null },
  ]);
  expect(groups).toEqual([{ fingerprint: 'f1', tests: ['a', 'c'] }]);
});

// Each rule alone on 64 KB, with text that makes a careless pattern backtrack.
describe('no rule is slow', () => {
  const size = 65_536;
  const fill = (piece: string) => piece.repeat(Math.ceil(size / piece.length)).slice(0, size);
  const hostile = [
    'a',
    '1',
    '1.',
    '00:',
    '2026-12-23T',
    '0x',
    '/a',
    '!/',
    '/tmp/',
    'c:\\a\\',
    '.a',
    'aaaaaaaa-',
    "thread '",
    '(',
    'at (',
    ':1',
    '\u001b[1;',
  ].map(fill);
  hostile.push(`/${fill('a')}`, `c:\\${fill('a\\')}`);

  test.each(RULES.map((rule) => [rule.name, rule] as const))('%s', (_name, rule) => {
    for (const input of hostile) {
      const start = performance.now();
      input.replace(rule.pattern, rule.replace);
      expect(performance.now() - start).toBeLessThan(200);
    }
  });

  test.each(LINE_PATTERNS.map((p) => [p.source, p] as const))(
    'line pattern %s',
    (_name, pattern) => {
      for (const input of [...hostile, ...hostile.map((h) => `at ${h}`), `File "${fill('a')}`]) {
        const start = performance.now();
        input.replace(pattern, '');
        expect(performance.now() - start).toBeLessThan(200);
      }
    },
  );

  test('the whole function', () => {
    for (const input of hostile) {
      const start = performance.now();
      fingerprint(failure('', input), { testName: 'a', checkoutDir: '/a' });
      fingerprint(failure(input));
      expect(performance.now() - start).toBeLessThan(200);
    }
  });
});
