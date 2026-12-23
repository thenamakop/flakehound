import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { normalizeTestId } from './normalize.js';

// Pieces that the rules care about, mixed with any Unicode.
const piece = fc.oneof(
  fc.constantFrom(
    '/tmp/',
    '/private',
    '/var/folders/',
    'C:\\Temp\\',
    'c:/x/temp/',
    '0x',
    '123456789',
    'abcdef0',
    '/w',
    '/',
    '\\',
    '.',
    ':',
    ' ',
    '\t',
    'e',
    'z',
    '\u0301',
    '<',
    '>',
    '#',
    '\u001f',
  ),
  fc.string({ unit: 'binary', maxLength: 3 }),
);
const text = fc.array(piece, { maxLength: 30 }).map((pieces) => pieces.join(''));

test('normalizing an id a second time changes nothing', async () => {
  await fc.assert(
    fc.property(
      text,
      text,
      text,
      fc.integer({ min: 20, max: 80 }),
      (suite, classname, name, max) => {
        const options = {
          paths: ['suite', 'classname'] as const,
          checkoutDir: '/w',
          maxLength: max,
        };
        const once = normalizeTestId({ suite, classname, name }, options);
        expect(normalizeTestId(once, options)).toEqual(once);
      },
    ),
    { numRuns: 5000 },
  );
});

test.each([
  ['an address before a temporary path', 's', 'a.0x123456789/tmp/x'],
  ['a space before the checkout directory', ' /w/a', 'n'],
  ['the checkout directory twice', '/w//w/a', 'n'],
  ['a cut inside a long hex number', 's', `${'z'.repeat(8)}-0x${'1'.repeat(40)}`],
])('normalizing twice changes nothing: %s', (_case, suite, name) => {
  const options = { paths: ['suite'] as const, checkoutDir: '/w', maxLength: 40 };
  const once = normalizeTestId({ suite, classname: '', name }, options);
  expect(normalizeTestId(once, options)).toEqual(once);
});
