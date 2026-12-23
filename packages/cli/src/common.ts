// The options that every command takes, and checks of option values.
import type { ParseArgsOptionsConfig } from 'node:util';
import { UsageError } from '@flakehound/node';

export const COMMON = {
  format: { type: 'string', default: 'table' },
  'no-color': { type: 'boolean', default: false },
  quiet: { type: 'boolean', default: false },
} satisfies ParseArgsOptionsConfig;

export const FORMATS = ['table', 'json', 'md'] as const;
export const DIALECTS = [
  'generic',
  'vitest',
  'jest',
  'pytest',
  'nextest',
  'gotestsum',
  'surefire',
  'playwright',
] as const;

export function oneOf<T extends string>(
  value: string | undefined,
  allowed: readonly T[],
  flag: string,
): T | undefined {
  if (value === undefined) return undefined;
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new UsageError(`${flag} must be one of ${allowed.join(', ')}`);
}

/** A number above `least` and, for a share, below `most`. */
export function numberOf(
  value: string | undefined,
  flag: string,
  { whole = false, most = Number.POSITIVE_INFINITY } = {},
): number | undefined {
  if (value === undefined) return undefined;
  const number = value.trim() === '' ? Number.NaN : Number(value);
  if (number > 0 && number < most && (!whole || Number.isInteger(number))) return number;
  const kind = whole ? 'a whole number of 1 or more' : 'a number above 0';
  throw new UsageError(
    `${flag} must be ${kind}${most < Number.POSITIVE_INFINITY ? ` and below ${most}` : ''}`,
  );
}
