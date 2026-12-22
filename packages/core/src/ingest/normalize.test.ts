import { describe, expect, test } from 'vitest';
import { normalizeTestId } from './normalize.js';

const name = (n: string) => normalizeTestId({ suite: 's', classname: 'c', name: n }).name;

describe('normalizeTestId: the examples of design 1.3', () => {
  test.each([
    ['test_tz[2024-03-10T02:30:00Z]', 'test_tz[2024-03-10T02:30:00Z]'],
    ['test_tz[2024-11-03T01:30:00Z]', 'test_tz[2024-11-03T01:30:00Z]'],
    ['test_repr[<Foo object at 0x7f3a1c2b4d90>]', 'test_repr[<Foo object at <addr>>]'],
    ['test_mask[0xFFFFFFFF]', 'test_mask[0xFFFFFFFF]'],
    ['test_x[1]', 'test_x[1]'],
  ])('%s', (input, expected) => {
    expect(name(input)).toBe(expected);
  });
});

describe('normalizeTestId', () => {
  test('text: NFC, one space for each run of whitespace, trimmed', () => {
    expect(name('  cafe\u0301 \t\n  adds ')).toBe('caf\u00e9 adds');
  });

  test.each([
    ['writes /tmp/pytest-12/out.json', 'writes <tmp>'],
    ['writes /var/folders/ab/T/x', 'writes <tmp>'],
    ['writes C:\\Users\\ci\\AppData\\Local\\Temp\\run7\\a.txt', 'writes <tmp>'],
    ['keeps src/tmp/a.ts', 'keeps src/tmp/a.ts'],
    ['keeps /home/ci/a.ts', 'keeps /home/ci/a.ts'],
  ])('temporary paths: %s', (input, expected) => {
    expect(name(input)).toBe(expected);
  });

  test('Windows and Linux paths give the same id', () => {
    const windows = normalizeTestId(
      { suite: 'C:\\work\\shop\\src\\a.test.ts', classname: 'x', name: 'n' },
      { paths: ['suite'], checkoutDir: 'C:\\work\\shop' },
    );
    const linux = normalizeTestId(
      { suite: '/home/ci/shop/src/a.test.ts', classname: 'x', name: 'n' },
      { paths: ['suite'], checkoutDir: '/home/ci/shop/' },
    );
    expect(windows).toEqual(linux);
    expect(windows.suite).toBe('src/a.test.ts');
  });

  test('test names are never treated as paths', () => {
    expect(name('splits a\\b')).toBe('splits a\\b');
  });

  test('repository rules run in the order written, before the built-in rules', () => {
    const rules = [
      { pattern: /order \d+/g, replace: 'order <n>' },
      { pattern: /order <n> at 0x[0-9a-f]+/g, replace: 'order' },
    ];
    const id = normalizeTestId(
      { suite: 's', classname: 'c', name: 'order 17 at 0x7f3a1c2b4d90' },
      { rules },
    );
    expect(id.name).toBe('order');
  });

  test('a long part is cut, and names that differ only at the end stay different', () => {
    const a = name(`${'x'.repeat(2000)}a`);
    const b = name(`${'x'.repeat(2000)}b`);
    expect(a).toHaveLength(1000);
    expect(a).not.toBe(b);
    expect(name(a)).toBe(a);
  });

  test('a cut does not split a surrogate pair', () => {
    for (const pad of [982, 983]) {
      const cut = name(`${'x'.repeat(pad)}${'\u{1f642}'.repeat(20)}`);
      expect(cut).not.toMatch(/\p{Cs}/u); // no lone surrogate
      expect(cut.length).toBeLessThanOrEqual(1000);
    }
  });
});
