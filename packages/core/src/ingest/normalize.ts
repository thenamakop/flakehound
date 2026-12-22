// Test identity, design 1.2 and 1.3.
import { createHash } from 'node:crypto';

export interface TestId {
  suite: string;
  classname: string;
  name: string;
}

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
const TEMP_PATH =
  /(?<![\w./\\>-])(?:\/private)?\/(?:tmp|var\/tmp|var\/folders)\/[^\s"'<>|,;)\]:]*/g;
const WINDOWS_TEMP_PATH =
  /(?<![\w>])[a-z]:[\\/](?:[^\\/:*?"<>|\n]+[\\/])*?temp[\\/][^\s"'<>|,;)\]:]*/gi;
const ADDRESS = /\b0x[0-9a-f]{9,16}\b/gi;

const clean = (text: string): string => text.normalize('NFC').replace(/\s+/g, ' ').trim();

export function normalizePath(path: string, checkoutDir?: string): string {
  let slashed = path.replaceAll('\\', '/');
  if (!checkoutDir) return slashed;
  const root = `${checkoutDir.replaceAll('\\', '/').replace(/\/+$/, '')}/`;
  while (slashed.startsWith(root)) slashed = slashed.slice(root.length).replace(/^\/+/, '');
  return slashed;
}

function cutLong(part: string, max: number): string {
  if (part.length <= max) return part;
  const hash = createHash('sha256').update(part).digest('hex').slice(0, 16);
  let end = max - hash.length - 1;
  const last = part.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  // The cut can leave the start of a long hex number, which now looks like an address.
  return `${part.slice(0, end).replace(ADDRESS, '<addr>')}#${hash}`;
}

function normalizePart(part: string, isPath: boolean, options: NormalizeOptions): string {
  let text = part
    .split(SUITE_SEPARATOR)
    .map((piece) =>
      // Cleaned before the path step, so that stray spaces cannot hide the checkout directory.
      isPath
        ? clean(normalizePath(clean(piece), options.checkoutDir && clean(options.checkoutDir)))
        : clean(piece),
    )
    .join(SUITE_SEPARATOR);
  for (const rule of options.rules ?? []) text = text.replace(rule.pattern, rule.replace);
  text = text
    .replace(TEMP_PATH, '<tmp>')
    .replace(WINDOWS_TEMP_PATH, '<tmp>')
    .replace(ADDRESS, '<addr>')
    .normalize('NFC');
  return cutLong(text, options.maxLength ?? 1000);
}

export function normalizeTestId(id: TestId, options: NormalizeOptions = {}): TestId {
  const part = (key: keyof TestId) =>
    normalizePart(id[key], options.paths?.includes(key) ?? false, options);
  return { suite: part('suite'), classname: part('classname'), name: part('name') };
}
