import { describe, expect, test } from 'vitest';
import { simpleRules } from './measure.mjs';

const of = (history) => simpleRules([...history].map((c) => c === 'F'));

describe('the simple rules', () => {
  // Design 4.5: one bug and its fix, with 2 changes in 9 pairs.
  test('the flip rule of the first plan flags an ordinary regression', () => {
    expect(of('PPPFFPPPPP')).toEqual({ any: 1, mixed: 1, flip: 1 });
  });

  test('the flip rule needs 10 results and enough changes', () => {
    expect(of('PPFFPPPPP')).toEqual({ any: 1, mixed: 1, flip: 0 });
    expect(of('PPPPPPPPPPF')).toEqual({ any: 1, mixed: 1, flip: 0 });
  });

  test('only passes and only failures', () => {
    expect(of('PPPPPPPPPP')).toEqual({ any: 0, mixed: 0, flip: 0 });
    expect(of('FFFFFFFFFF')).toEqual({ any: 1, mixed: 0, flip: 0 });
  });
});
