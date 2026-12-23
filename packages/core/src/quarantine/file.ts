// `.flakeverdict/quarantine.json`: known flaky tests, each with a reason, an owner and an expiry date
// (design 9.6). People write it, so it is read strictly: a file with a fault counts as damaged.
import { isObject } from '../history/record.js';
import { compare, keyOf } from '../ingest/normalize.js';
import { HIDDEN } from '../report/escape.js';

export interface QuarantineEntry {
  id: [suite: string, classname: string, name: string];
  /** The source file that the report named, or null when it named none. */
  file: string | null;
  reason: string;
  owner: string;
  /** Dates as YYYY-MM-DD. */
  addedAt: string;
  /** The first day on which the entry no longer counts. */
  expiresAt: string;
}

export class QuarantineError extends Error {
  override name = 'QuarantineError';
}

export const idOf = ({ id: [suite, classname, name] }: QuarantineEntry): string =>
  keyOf({ suite, classname, name });

export const isDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(value) &&
  // A day that does not exist is moved to another one, or is no date at all.
  new Date(`${value}T00:00:00Z`).toJSON()?.startsWith(value) === true;

export const isExpired = ({ expiresAt }: QuarantineEntry, today: string): boolean =>
  today >= expiresAt;

const KEYS = ['id', 'file', 'reason', 'owner', 'addedAt', 'expiresAt'];
const text = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

function entryOf(value: unknown, at: number): QuarantineEntry {
  const bad = (what: string) => new QuarantineError(`entry ${at + 1} ${what}`);
  if (!isObject(value)) throw bad('is not an object');
  const unknown = Object.keys(value).find((key) => !KEYS.includes(key));
  if (unknown !== undefined) throw bad(`has an unknown key, ${unknown}`);
  const { id, file = null, reason, owner, addedAt, expiresAt } = value;
  if (!(Array.isArray(id) && id.length === 3 && id.every((part) => typeof part === 'string'))) {
    throw bad('needs an id of three texts: suite, class and name');
  }
  if (!(file === null || typeof file === 'string')) throw bad('has a file that is not a text');
  if (!text(reason) || !text(owner)) throw bad('needs a reason and an owner');
  if (!isDate(addedAt) || !isDate(expiresAt)) throw bad('needs addedAt and expiresAt as dates');
  return { id: id as QuarantineEntry['id'], file, reason, owner, addedAt, expiresAt };
}

export function parseQuarantine(content: string): QuarantineEntry[] {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch (error) {
    throw new QuarantineError(`not JSON: ${(error as Error).message}`);
  }
  if (
    !isObject(value) ||
    Object.keys(value).some((key) => key !== 'version' && key !== 'entries')
  ) {
    throw new QuarantineError('must be an object with version and entries');
  }
  if (value.version !== 1) throw new QuarantineError('version must be 1');
  if (!Array.isArray(value.entries)) throw new QuarantineError('entries must be a list');
  return value.entries.map(entryOf);
}

const unit = (code: number): string => `\\u${code.toString(16).padStart(4, '0')}`;
const visible = (char: string): string =>
  char
    .split('')
    .map((half) => unit(half.charCodeAt(0)))
    .join('');

/** By test, then by file. */
export const byEntry = (a: QuarantineEntry, b: QuarantineEntry): number =>
  compare(idOf(a), idOf(b)) || compare(a.file ?? '', b.file ?? '');

/** One order whatever the input, so that a change to the file is easy to review. */
export function formatQuarantine(entries: readonly QuarantineEntry[]): string {
  const sorted = [...entries].sort(byEntry);
  const list = sorted.map(({ id, file, reason, owner, addedAt, expiresAt }) => ({
    id,
    ...(file === null ? {} : { file }),
    reason,
    owner,
    addedAt,
    expiresAt,
  }));
  // A test name comes from a report, and a person reviews this file in a diff.
  const content = JSON.stringify({ version: 1, entries: list }, null, 2)
    .replace(HIDDEN, visible)
    .replace(/[\u007f-\u009f]/g, visible);
  return `${content}\n`;
}
