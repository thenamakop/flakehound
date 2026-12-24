// The options that every command takes.
import { join, resolve, sep } from 'node:path';
import type { ParseArgsOptionsConfig } from 'node:util';
import { projectRoot } from '@flakeverdict/node';

/** Whether a path to write lies in the folder whose files people write. */
export const inOwnFolder = (path: string): boolean =>
  resolve(path).startsWith(join(projectRoot(), '.flakeverdict') + sep);

export const COMMON = {
  format: { type: 'string', default: 'table' },
  'no-color': { type: 'boolean', default: false },
  quiet: { type: 'boolean', default: false },
} satisfies ParseArgsOptionsConfig;

export const FORMATS = ['table', 'json', 'md'] as const;

export { DIALECTS, numberOf, oneOf } from '@flakeverdict/node';
