// The options that every command takes.
import type { ParseArgsOptionsConfig } from 'node:util';

export const COMMON = {
  format: { type: 'string', default: 'table' },
  'no-color': { type: 'boolean', default: false },
  quiet: { type: 'boolean', default: false },
} satisfies ParseArgsOptionsConfig;

export const FORMATS = ['table', 'json', 'md'] as const;

export { DIALECTS, numberOf, oneOf } from '@flakeverdict/node';
