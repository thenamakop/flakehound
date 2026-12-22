// Streams one report into test cases. The parser rules are in ADR 0014.
import { SaxesParser, type SaxesTagPlain } from 'saxes';
import { ReportError } from './errors.js';
import type { Limits, ReportSource } from './model.js';

const RESULT_TAGS = [
  'failure',
  'error',
  'flakyFailure',
  'flakyError',
  'rerunFailure',
  'rerunError',
  'skipped',
] as const;

export type ResultTag = (typeof RESULT_TAGS)[number];

const isResultTag = (tag: string): tag is ResultTag =>
  (RESULT_TAGS as readonly string[]).includes(tag);

export interface RawResult {
  tag: ResultTag;
  type: string;
  message: string;
  body: string;
  durationMs: number | null;
}

export interface RawSuite {
  /** Differs for every `testsuite` element of the report. */
  seq: number;
  name: string;
  hostname: string | null;
}

export interface RawCase {
  classname: string;
  name: string;
  file: string | null;
  durationMs: number | null;
  /** Enclosing suites, outermost first. */
  suites: RawSuite[];
  results: RawResult[];
}

/** What the report says about the program that wrote it. */
export interface Signs {
  rootTag: string;
  rootAttributes: Record<string, string>;
  goVersion: boolean;
}

export interface Handlers {
  testcase(testcase: RawCase, signs: Signs): void;
  /** A result element that belongs to no test case. */
  stray(result: RawResult, suites: RawSuite[]): void;
}

const durationMs = (seconds: string | undefined): number | null => {
  const value = Number(seconds || Number.NaN);
  return Number.isFinite(value) && value >= 0 ? value * 1000 : null;
};

const NAMED_ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);

/** Characters that XML 1.0 forbids (surrogates cannot come out of the decoder). */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for
const FORBIDDEN = /[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g;

const isXmlChar = (code: number): boolean =>
  code === 9 ||
  code === 10 ||
  code === 13 ||
  (code >= 0x20 && code <= 0xd7ff) ||
  (code >= 0xe000 && code <= 0xfffd) ||
  code >= 0x10000;

// A subclass, not instance properties: on a plain SaxesParser an eighth handler makes parsing
// several times slower (ADR 0014).
class Parser extends SaxesParser {
  /** Forbidden characters that were replaced with U+FFFD. */
  replaced = 0;
}

// saxes declares this method private, so a subclass cannot override it in TypeScript. That is why
// saxes is pinned to an exact version.
Object.defineProperty(Parser.prototype, 'parseEntity', {
  value(this: Parser, entity: string): string {
    const named = NAMED_ENTITIES.get(entity);
    if (named !== undefined) return named;
    const [, hex, decimal] = /^#(?:x([0-9a-fA-F]+)|([0-9]+))$/.exec(entity) ?? [];
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
    if (!(code <= 0x10ffff)) {
      this.fail(entity.startsWith('#') ? 'malformed character entity.' : 'undefined entity.');
    }
    if (isXmlChar(code)) return String.fromCodePoint(code);
    this.replaced++;
    return '\ufffd';
  },
});

type Encoding = 'utf-8' | 'utf-16le' | 'utf-16be';

/** By the byte order mark. Null for anything that is neither UTF-8 nor marked UTF-16. */
function detectEncoding([a, b, c, d]: Uint8Array): Encoding | null {
  if (a === 0xff && b === 0xfe) return c === 0 && d === 0 ? null : 'utf-16le';
  if (a === 0xfe && b === 0xff) return 'utf-16be';
  return a === 0 || b === 0 ? null : 'utf-8'; // a zero byte: UTF-16 or UTF-32 without a mark
}

export interface ReadResult {
  signs: Signs;
  /** Notes about the report, each a sentence that follows its name. */
  notes: string[];
}

const count = (n: number): string => n.toLocaleString('en-US');

export async function readReport(
  source: ReportSource,
  limits: Limits,
  handlers: Handlers,
): Promise<ReadResult> {
  const parser = new Parser();
  const notes: string[] = [];
  let encoding: Encoding = 'utf-8';
  const signs: Signs = { rootTag: '', rootAttributes: {}, goVersion: false };
  const open: string[] = [];
  const suites: RawSuite[] = [];
  let seq = 0;
  let testcase: RawCase | null = null;
  let result: RawResult | null = null;
  let resultDepth = 0;
  let capturing = false;

  const fail = (reason: string, cause?: unknown): never => {
    throw new ReportError(source.name, reason, parser.line, parser.column, { cause });
  };

  const reject = (reason: string, cause?: unknown): never => {
    throw new ReportError(source.name, reason, null, null, { cause });
  };
  const label = (): string => (encoding === 'utf-8' ? 'UTF-8' : 'UTF-16');

  const onText = (text: string): void => {
    if (!result) return;
    const { type, message, body } = result;
    const room = limits.maxMessageLength - type.length - message.length - body.length;
    if (room > 0) result.body += text.slice(0, room);
  };

  // Listen for text only where it is kept, so that logs are not collected (ADR 0014).
  const setCapture = (on: boolean): void => {
    if (on === capturing) return;
    capturing = on;
    if (on) {
      parser.on('text', onText);
      parser.on('cdata', onText);
    } else {
      parser.off('text');
      parser.off('cdata');
    }
  };
  const wantsText = (): boolean =>
    result !== null &&
    (open.length === resultDepth ||
      (open.length === resultDepth + 1 && open.at(-1) === 'stackTrace'));

  parser.on('error', (error) => fail(error.message.replace(/^\d+:\d+: /, ''), error));
  parser.on('doctype', () => fail('a DOCTYPE is not allowed'));
  parser.on('xmldecl', ({ encoding: declared }) => {
    if (declared === undefined) return;
    const name = declared.toLowerCase();
    if (name === encoding || (name === 'utf-16' && encoding !== 'utf-8')) return;
    const said = `is ${label()}, but its XML declaration says ${declared.slice(0, 40)}`;
    // Windows PowerShell 5.1 writes this when `>` redirects a report.
    if (name === 'utf-8' && encoding !== 'utf-8') notes.push(`${said}; read as UTF-16`);
    else reject(said);
  });
  parser.on('opentag', (tag: SaxesTagPlain) => {
    const attributes = tag.attributes;
    if (open.length >= limits.maxDepth) {
      fail(`elements are nested more than ${count(limits.maxDepth)} deep`);
    }
    // ponytail: checked when the tag is complete; maxFileBytes bounds what is buffered until then.
    for (const value of Object.values(attributes)) {
      if (value.length > limits.maxAttributeLength) {
        fail(`an attribute is longer than ${count(limits.maxAttributeLength)} characters`);
      }
    }
    const parent = open.at(-1);
    open.push(tag.name);
    if (parent === undefined) {
      signs.rootTag = tag.name;
      signs.rootAttributes = { ...attributes };
    }
    if (tag.name === 'testsuite') {
      suites.push({
        seq: seq++,
        name: attributes.name ?? '',
        hostname: attributes.hostname ?? null,
      });
    } else if (tag.name === 'testcase') {
      if (testcase) fail('testcase inside a testcase');
      testcase = {
        classname: attributes.classname ?? '',
        name: attributes.name ?? '',
        file: attributes.file ?? null,
        durationMs: durationMs(attributes.time),
        suites: suites.slice(),
        results: [],
      };
    } else if (tag.name === 'property' && attributes.name === 'go.version') {
      signs.goVersion = true;
    } else if (isResultTag(tag.name) && !result) {
      const direct = testcase ? parent === 'testcase' : parent?.startsWith('testsuite');
      if (direct) {
        const type = (attributes.type ?? '').slice(0, limits.maxMessageLength);
        const message = (attributes.message ?? '').slice(0, limits.maxMessageLength - type.length);
        result = {
          tag: tag.name,
          type,
          message,
          body: '',
          durationMs: durationMs(attributes.time),
        };
        resultDepth = open.length;
      }
    }
    setCapture(wantsText());
  });
  parser.on('closetag', (tag) => {
    if (result && open.length === resultDepth) {
      result.body = result.body.trim();
      if (testcase) testcase.results.push(result);
      else handlers.stray(result, suites.slice());
      result = null;
    } else if (tag.name === 'testcase' && testcase) {
      handlers.testcase(testcase, signs);
      testcase = null;
    } else if (tag.name === 'testsuite') {
      suites.pop();
    }
    open.pop();
    setCapture(wantsText());
  });

  // Anything the parser throws rejects this report only, for example a string that gets too long.
  const guard = (parse: () => void): void => {
    try {
      parse();
    } catch (error) {
      if (error instanceof ReportError) throw error;
      fail(`could not be read: ${error instanceof Error ? error.message : String(error)}`, error);
    }
  };

  let decoder: TextDecoder | undefined;
  const feed = (chunk?: Uint8Array): void => {
    if (!decoder) {
      encoding =
        detectEncoding(chunk ?? new Uint8Array()) ??
        reject('is neither UTF-8 nor UTF-16 with a byte order mark');
      decoder = new TextDecoder(encoding, { fatal: true });
    }
    let text = '';
    try {
      text = decoder.decode(chunk, { stream: chunk !== undefined });
    } catch (error) {
      reject(`has bytes that are not valid ${label()}`, error);
    }
    // One character for one, so line and column stay right.
    text = text.replace(FORBIDDEN, () => {
      parser.replaced++;
      return '\ufffd';
    });
    guard(() => parser.write(text));
  };

  let size = 0;
  let head: Uint8Array | null = new Uint8Array(); // held until the encoding can be detected
  for await (const chunk of source.data) {
    size += chunk.length;
    if (size > limits.maxFileBytes) reject(`is larger than ${count(limits.maxFileBytes)} bytes`);
    if (!head) {
      feed(chunk);
      continue;
    }
    head = head.length === 0 ? chunk : Buffer.concat([head, chunk]);
    if (head.length < 4) continue;
    feed(head);
    head = null;
  }
  if (head) feed(head);
  feed();
  guard(() => parser.close());
  if (parser.replaced > 0) {
    notes.push(`${count(parser.replaced)} illegal characters were replaced with \ufffd`);
  }
  return { signs, notes };
}
