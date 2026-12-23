// One failure to one short code, design 7.2 and 7.3.
import { createHash } from 'node:crypto';
import type { Failure } from '../ingest/model.js';
import { compare, TEMP_PATH, WINDOWS_TEMP_PATH } from '../ingest/normalize.js';

/** Fingerprints made with different versions are never compared. */
export const FINGERPRINT_RULES = 1;

export interface FingerprintOptions {
  checkoutDir?: string;
  /** The test's own name, so that messages that differ only in it form one group (design 7.3). */
  testName?: string;
  /** Keep the thread id in a Rust panic message. It differs in every run. */
  keepThreadIds?: boolean;
}

/** A fingerprint is made from at most this much text, so a cut job does not change it (design 9.2). */
const TEXT_LENGTH = 4096;
const LINES = 10;
/** Messages that a runner writes whatever happened, so the body says more. */
const FIXED_MESSAGES = new Set(['Failed']);

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape character is what is removed
const COLORS = /(?:\x1b|\ufffd|#x1B)\[[0-9;:]*m/g;
const MARKERS = /^(?:=== (?:RUN|PAUSE|CONT|NAME)\b|--- (?:FAIL|PASS|SKIP)\b|Traceback \()/;
const FRAMES = [
  // JavaScript and Java. A frame ends in a location, so "at 11:05:07" is not one.
  /^at .*(?::\d+\)|\((?:<anonymous>|native|Native Method|Unknown Source)\)|\.[a-z]\w*(?::\d+){1,2})$/,
  /^❯ /, // Vitest
  /^File ".*", line \d+/, // Python
  /^goroutine \d+ \[/, // Go
  /^stack backtrace:/, // Rust
];

/** The patterns that pick the lines, exported so that they are timed too. */
export const LINE_PATTERNS = [COLORS, MARKERS, ...FRAMES];

interface Rule {
  name: string;
  pattern: RegExp;
  replace: string;
}

/** In this order. */
export const RULES: readonly Rule[] = [
  {
    name: 'rust thread id',
    pattern: /\bthread '([^'\n]*)' \(\d+\)/g,
    replace: "thread '$1' (<n>)",
  },
  {
    name: 'uuid',
    pattern: /\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi,
    replace: '<uuid>',
  },
  {
    name: 'time',
    pattern:
      /\b\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:[.,]\d+)?)?(?:Z|[+-]\d\d:?\d\d)?|\b\d\d:\d\d:\d\d(?:[.,]\d+)?\b/g,
    replace: '<time>',
  },
  { name: 'temporary path', pattern: TEMP_PATH, replace: '<tmp>' },
  { name: 'windows temporary path', pattern: WINDOWS_TEMP_PATH, replace: '<tmp>' },
  { name: 'address', pattern: /\b0x[0-9a-f]+\b/gi, replace: '<addr>' },
  {
    name: 'absolute path',
    pattern:
      /(?:\b[a-z]:[\\/]|(?<![\w:/\\>.<-])\/)(?:[^\s\\/:"'<>|()]+[\\/])+(?=[^\s\\/:"'<>|()]|<(?:uuid|time|addr|test)>)/gi,
    replace: '<path>/',
  },
  {
    // A file name ends in a known extension, so that `status.code:404` keeps its number.
    // ponytail: a hand-kept list, and an extension that is not on it keeps its line numbers.
    // Add it here, and raise FINGERPRINT_RULES once a release has shipped.
    name: 'line and column',
    pattern:
      /(\.(?:bats|c|cc|cjs|clj|cljc|cljs|coffee|cpp|cr|cs|css|csv|cts|cxx|dart|ejs|elm|erb|erl|ex|exs|feature|fs|go|gradle|groovy|h|hh|hpp|hs|html|hxx|java|jl|js|json|jsx|kt|kts|less|lua|m|mjs|ml|mm|mts|nim|php|pl|proto|ps1|psm1|py|rb|rs|scala|scss|sh|sol|sql|svelte|swift|tf|toml|ts|tsx|vb|vue|xml|yaml|yml|zig)\b|<tmp>):\d+(?::\d+)?/gi,
    replace: '$1:<line>',
  },
  {
    name: 'hexadecimal',
    pattern: /\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{12,64}\b/gi,
    replace: '<hex>',
  },
  {
    name: 'number',
    pattern:
      // After a letter, only 9 digits or more count: `TS2304` is an error code, and
      // `user1734950000123` is a new id in every run.
      /\b\d+(?:\.\d+)? ?(?:ns|us|µs|ms|s|KB|MB|GB|KiB|MiB|GiB)\b|(?<![A-Za-z\d]|\d\.)\d{4,}(?!\.?\d)|(?<=[A-Za-z])\d{9,}(?!\.?\d)/g,
    replace: '<n>',
  },
];

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Failure text as the reader would have cut it: type, then message, then body. */
function chosen({ type, message, body }: Failure): string {
  let left = TEXT_LENGTH;
  const take = (part: string): string => {
    const taken = part.slice(0, left);
    left -= taken.length;
    return taken;
  };
  const head = take(type);
  const short = take(message).replace(COLORS, '').trim();
  const long = take(body);
  const fixed = short === '' || FIXED_MESSAGES.has(short);
  const main = fixed ? long : short;
  return main.trim() === '' ? '' : head === '' ? main : `${head}\n${main}`;
}

function cut(text: string, hasType: boolean): string {
  const kept: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '' || MARKERS.test(line)) continue;
    if (FRAMES.some((frame) => frame.test(line))) break;
    if (kept.push(line) === LINES) break;
  }
  // A type alone says too little to tell two failures apart.
  return hasType && kept.length < 2 ? '' : kept.join('\n');
}

/** The text that is hashed, or null when the failure says nothing. */
export function fingerprintText(failure: Failure, options: FingerprintOptions = {}): string | null {
  let text = cut(chosen(failure).replace(COLORS, ''), failure.type !== '');
  // `file:///home/x` is the path `/home/x`, and `file:///C:/x` is `C:/x`.
  text = text.replace(/\bfile:\/\/(?:\/(?=[a-z]:[\\/])|(?=\/))/gi, '');
  const dir = options.checkoutDir?.replace(/[\\/]+$/, '');
  if (dir) {
    const either = literal(dir).replace(/\\\\|\//g, '[\\\\/]');
    text = text.replace(new RegExp(`(?<![\\w./\\\\-])${either}[\\\\/]`, 'g'), '');
  }
  if (options.testName) {
    // Not inside a path: a test named `tmp` must leave `/tmp/abc` to the path rules.
    const name = new RegExp(`(?<![\\w\\\\/])${literal(options.testName)}(?!\\w)`, 'g');
    text = text.replace(name, '<test>');
  }
  for (const rule of RULES) {
    if (options.keepThreadIds && rule.name === 'rust thread id') continue;
    text = text.replace(rule.pattern, rule.replace);
  }
  return text === '' ? null : text;
}

export function fingerprint(failure: Failure, options: FingerprintOptions = {}): string | null {
  const text = fingerprintText(failure, options);
  return text === null ? null : createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/** One stored fingerprint with the version of the rules that made it. */
export interface StoredFingerprint {
  fingerprint: string | null;
  rules: number;
}

/** Unknown never counts as the same (design 7.2). */
export const sameFailure = (a: StoredFingerprint, b: StoredFingerprint): boolean =>
  a.fingerprint !== null && a.fingerprint === b.fingerprint && a.rules === b.rules;

export interface Group<T> {
  fingerprint: string;
  tests: T[];
}

/** Failures of one report that share a fingerprint, the largest group first (design 7.3). */
export function groupByFingerprint<T>(
  failures: Iterable<{ test: T; fingerprint: string | null }>,
): Group<T>[] {
  const groups = new Map<string, T[]>();
  for (const { test, fingerprint: print } of failures) {
    if (print === null) continue;
    const tests = groups.get(print);
    if (tests) tests.push(test);
    else groups.set(print, [test]);
  }
  return [...groups]
    .filter(([, tests]) => tests.length > 1)
    .map(([print, tests]) => ({ fingerprint: print, tests }))
    .sort((a, b) => b.tests.length - a.tests.length || compare(a.fingerprint, b.fingerprint));
}
