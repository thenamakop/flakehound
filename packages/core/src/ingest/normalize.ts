// Test identity, design 1.2 and 1.3.
import { createHash } from 'node:crypto';

export interface TestId {
  suite: string;
  classname: string;
  name: string;
}

/** The lookup key of an id (design 1.2). A joined string would not be safe. */
export const keyOf = (id: TestId): string => JSON.stringify([id.suite, id.classname, id.name]);

/** Code unit order, so that no output depends on the locale. */
export const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The version of the built-in rules. Ids made with another version start a fresh history. */
export const ID_RULES = 1;

/**
 * Joins the names of nested suites. XML 1.0 cannot contain this character, so no suite name can
 * imitate the nesting. Show it as " > ".
 */
export const SUITE_SEPARATOR = '\u001f';

export interface NormalizeRule {
  pattern: RegExp; // needs the g flag to replace every match
  replace: string;
}

export interface NormalizeOptions {
  /** Which parts hold a file path (decided by the dialect). */
  paths?: readonly (keyof TestId)[];
  checkoutDir?: string;
  rules?: readonly NormalizeRule[];
  maxLength?: number;
}

// Neither path may start right after ">", so that replacing an address first creates no new match.
export const TEMP_PATH =
  /(?<![\w./\\>-])(?:\/private)?\/(?:tmp|var\/tmp|var\/folders)\/[^\s"'<>|,;)\]:]*/g;
export const WINDOWS_TEMP_PATH =
  /(?<![\w>])[a-z]:[\\/](?:[^\\/:*?"<>|\n]+[\\/])*?temp[\\/][^\s"'<>|,;)\]:]*/gi;
const ADDRESS = /\b0x[0-9a-f]{9,16}\b/gi;

// NFC sorts a run of combining marks in quadratic time. No real text has more than 30 in a row
// (the Stream-Safe limit of UAX 15), so such a text is left as it is.
const LONG_MARK_RUN = /\p{M}{31}/u;
const nfc = (text: string): string => (LONG_MARK_RUN.test(text) ? text : text.normalize('NFC'));

const clean = (text: string): string => nfc(text).replace(/\s+/g, ' ').trim();

export function normalizePath(path: string, checkoutDir?: string): string {
  let slashed = path.replaceAll('\\', '/');
  if (!checkoutDir) return slashed;
  const root = `${checkoutDir.replaceAll('\\', '/').replace(/\/+$/, '')}/`;
  while (slashed.startsWith(root)) slashed = slashed.slice(root.length).replace(/^\/+/, '');
  return slashed;
}

/** A copy that does not keep the larger string alive that it was sliced from. */
export const detach = (text: string): string =>
  text.length < 13 ? text : Buffer.from(text).toString(); // V8 copies shorter slices itself

export function cutLong(part: string, max: number): string {
  if (part.length <= max) return part;
  const hash = createHash('sha256').update(part).digest('hex').slice(0, 16);
  let end = max - hash.length - 1;
  const last = part.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  // The cut can leave the start of a long hex number, which now looks like an address.
  return detach(`${part.slice(0, end).replace(ADDRESS, '<addr>')}#${hash}`);
}

function normalizeName(piece: string, isPath: boolean, options: NormalizeOptions): string {
  // Cleaned before the path step, so that stray spaces cannot hide the checkout directory.
  let text = isPath
    ? clean(normalizePath(clean(piece), options.checkoutDir && clean(options.checkoutDir)))
    : clean(piece);
  for (const rule of options.rules ?? []) text = text.replace(rule.pattern, rule.replace);
  text = nfc(
    text.replace(TEMP_PATH, '<tmp>').replace(WINDOWS_TEMP_PATH, '<tmp>').replace(ADDRESS, '<addr>'),
  );
  return cutLong(text, options.maxLength ?? 1000);
}

/** The text of one suite nested in another, whose own parts are already normalized. */
export function nestSuite(parent: string, child: string, options: NormalizeOptions): string {
  return cutLong(`${parent}${SUITE_SEPARATOR}${child}`, options.maxLength ?? 1000);
}

/**
 * One part of an id. The steps apply to each nested suite's name, so that the work for a suite is
 * done once, however many tests are below it.
 */
export function normalizePart(part: string, isPath: boolean, options: NormalizeOptions): string {
  return part
    .split(SUITE_SEPARATOR)
    .map((piece) => normalizeName(piece, isPath, options))
    .reduce((parent, child) => nestSuite(parent, child, options));
}

export function normalizeTestId(id: TestId, options: NormalizeOptions = {}): TestId {
  const part = (key: keyof TestId) =>
    normalizePart(id[key], options.paths?.includes(key) ?? false, options);
  return { suite: part('suite'), classname: part('classname'), name: part('name') };
}
