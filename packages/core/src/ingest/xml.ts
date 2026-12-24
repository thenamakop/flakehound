// Streams one report into test cases. The parser rules are in ADR 0014.
import { SaxesParser, type SaxesTagPlain } from 'saxes';
import { ReportError } from './errors.js';
import type { Limits, ReportSource } from './model.js';
import { detach } from './normalize.js';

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
  /** The longest name a processing instruction may have. */
  maxName = 0;
}

// The check between pieces never sees a name that ends inside one piece, so it is checked here too.
// saxes calls `piHandler` if there is one. It is on the prototype because one more handler set with
// `on` makes parsing several times slower (ADR 0014).
// ponytail: names a private property; a parser with size limits would replace it.
Object.defineProperty(Parser.prototype, 'piHandler', {
  value(this: Parser, { target }: { target: string }): void {
    if (target.length > this.maxName) this.fail(longName(this.maxName));
  },
});

// saxes declares this method private, so a subclass cannot override it in TypeScript. That is why
// saxes is pinned to an exact version.
// ponytail: replaces a private method; use a public entity option when saxes has one.
Object.defineProperty(Parser.prototype, 'parseEntity', {
  value(this: Parser, entity: string): string {
    if (entity.length > MAX_ENTITY_LENGTH) {
      this.fail(`an entity reference is longer than ${count(MAX_ENTITY_LENGTH)} characters.`);
    }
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

/**
 * What saxes collects until a construct ends: text, CDATA, comments, processing instructions and
 * attribute values in `text`, and so on. A report that never ends one would grow them without limit.
 * ponytail: private state of the pinned saxes; a parser with size limits would replace it.
 */
interface Held {
  text: string;
  name: string;
  entity: string;
  attribList: unknown[];
  piTarget: string;
}

/** The parser gets the text in pieces of this size, and what it holds is checked between them. */
const SLICE = 2 ** 16;
const MAX_ENTITY_LENGTH = 1000;
/** What a failure keeps once the job has used up `maxTotalTextLength`. */
const SHORT_TEXT_LENGTH = 4096;

/** Failure text that the job may still keep in full. */
export interface TextBudget {
  left: number;
}

type Encoding = 'utf-8' | 'utf-16le' | 'utf-16be';

/** By the byte order mark. Null for anything that is neither UTF-8 nor marked UTF-16. */
function detectEncoding([a, b, c, d]: Uint8Array): Encoding | null {
  if (a === 0xff && b === 0xfe) return c === 0 && d === 0 ? null : 'utf-16le';
  if (a === 0xfe && b === 0xff) return 'utf-16be';
  return a === 0 || b === 0 ? null : 'utf-8'; // a zero byte: UTF-16 or UTF-32 without a mark
}

/** A suite that counts more failures and errors than it shows. */
export interface Short {
  /** null for the counts at the top of the report. */
  suite: string | null;
  declared: number;
  shown: number;
}

/** Suites of one report that are listed. */
const MOST_SHORT = 100;

/** A count as a suite declares it, where it is one. */
const declaredBy = (value: string | undefined): number => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export interface ReadResult {
  signs: Signs;
  /** Where the report counts more than it shows (design 11.2). */
  short: Short[];
  /** Notes about the report, each a sentence that follows its name. */
  notes: string[];
}

const count = (n: number): string => n.toLocaleString('en-US');
const longName = (max: number): string => `a name is longer than ${count(max)} characters`;

export async function readReport(
  source: ReportSource,
  limits: Limits,
  budget: TextBudget,
  handlers: Handlers,
): Promise<ReadResult> {
  const parser = new Parser();
  const notes: string[] = [];
  let encoding: Encoding = 'utf-8';
  const signs: Signs = { rootTag: '', rootAttributes: {}, goVersion: false };
  const open: string[] = [];
  const suites: RawSuite[] = [];
  /** For each open suite: what it declares, what it shows, and whether it holds suites. */
  const tallies: { declared: number; shown: number; holds: boolean }[] = [];
  const short: Short[] = [];
  /** Failures and errors that the whole report shows. */
  let shown = 0;
  let seq = 0;
  let testcase: RawCase | null = null;
  let result: RawResult | null = null;
  let resultDepth = 0;
  let textLength = 0;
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
    const room = textLength - type.length - message.length - body.length;
    // Space before the body does not count, so that a smaller limit keeps a prefix of the same text.
    if (room > 0) result.body += (body === '' ? text.trimStart() : text).slice(0, room);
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
  parser.on('xmldecl', ({ version, encoding: declared, standalone }) => {
    // A value this long was shortened while it was read, so it was never checked as a whole.
    if ([version, declared, standalone].some((v) => (v?.length ?? 0) > limits.maxAttributeLength)) {
      fail('its XML declaration is longer than an attribute may be');
    }
    if (declared === undefined) return;
    const name = declared.toLowerCase();
    if (name === encoding || (name === 'utf-16' && encoding !== 'utf-8')) return;
    const said = `is ${label()}, but its XML declaration says ${declared.slice(0, 40)}`;
    // Windows PowerShell 5.1 writes this when `>` redirects a report.
    if (name === 'utf-8' && encoding !== 'utf-8') notes.push(`${said}; read as UTF-16`);
    else reject(said);
  });
  const tooManyAttributes = (): never =>
    fail(`an element has more than ${count(limits.maxAttributes)} attributes`);
  const nameTooLong = (): never => fail(longName(limits.maxAttributeLength));
  parser.maxName = limits.maxAttributeLength;
  const isLongName = (name: string): boolean => name.length > limits.maxAttributeLength;
  parser.on('opentag', (tag: SaxesTagPlain) => {
    const attributes = tag.attributes;
    if (open.length >= limits.maxDepth) {
      fail(`elements are nested more than ${count(limits.maxDepth)} deep`);
    }
    const values = Object.values(attributes);
    if (values.length > limits.maxAttributes) tooManyAttributes();
    if (isLongName(tag.name) || Object.keys(attributes).some(isLongName)) nameTooLong();
    for (const value of values) {
      if (value.length > limits.maxAttributeLength) {
        fail(`an attribute is longer than ${count(limits.maxAttributeLength)} characters`);
      }
    }
    const parent = open.at(-1);
    open.push(tag.name);
    if (parent === undefined) {
      signs.rootTag = tag.name;
      signs.rootAttributes = Object.fromEntries(
        Object.entries(attributes).map(([key, value]) => [key, detach(value)]),
      );
    }
    if (tag.name === 'testsuite') {
      const outer = tallies.at(-1);
      if (outer) outer.holds = true;
      const declared = declaredBy(attributes.failures) + declaredBy(attributes.errors);
      tallies.push({ declared, shown: 0, holds: false });
      suites.push({
        seq: seq++,
        name: detach(attributes.name ?? ''),
        hostname: attributes.hostname === undefined ? null : detach(attributes.hostname),
      });
    } else if (tag.name === 'testcase') {
      if (testcase) fail('testcase inside a testcase');
      testcase = {
        classname: detach(attributes.classname ?? ''),
        name: detach(attributes.name ?? ''),
        file: attributes.file === undefined ? null : detach(attributes.file),
        durationMs: durationMs(attributes.time),
        suites: suites.slice(),
        results: [],
      };
    } else if (tag.name === 'property' && attributes.name === 'go.version') {
      signs.goVersion = true;
    } else if (isResultTag(tag.name) && !result) {
      const direct = testcase ? parent === 'testcase' : parent?.startsWith('testsuite');
      if (direct) {
        textLength =
          budget.left > 0
            ? limits.maxMessageLength
            : Math.min(limits.maxMessageLength, SHORT_TEXT_LENGTH);
        const type = detach((attributes.type ?? '').slice(0, textLength));
        const message = detach((attributes.message ?? '').slice(0, textLength - type.length));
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
      result.body = detach(result.body.trim());
      budget.left -= result.type.length + result.message.length + result.body.length;
      const tally = tallies.at(-1);
      if (!testcase) {
        if (result.tag === 'failure' || result.tag === 'error') {
          shown++;
          if (tally) tally.shown++;
        }
        handlers.stray(result, suites.slice());
      } else if (testcase.results.push(result) > limits.maxResults) {
        fail(`a test case has more than ${count(limits.maxResults)} results`);
      }
      result = null;
    } else if (tag.name === 'testcase' && testcase) {
      // A case with a failure and an error can be counted once under each.
      const tally = tallies.at(-1);
      for (const kind of ['failure', 'error']) {
        if (!testcase.results.some((r) => r.tag === kind)) continue;
        shown++;
        if (tally) tally.shown++;
      }
      handlers.testcase(testcase, signs);
      testcase = null;
    } else if (tag.name === 'testsuite') {
      const suite = suites.pop();
      const tally = tallies.pop();
      if (suite && tally && !tally.holds && tally.declared > tally.shown) {
        const { declared, shown } = tally;
        if (short.length < MOST_SHORT) short.push({ suite: suite.name, declared, shown });
      }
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

  // What is kept of anything is shorter than this, and a longer attribute stays over its limit.
  const keep = Math.max(limits.maxAttributeLength, limits.maxMessageLength) + 1;
  const held = parser as unknown as Held;
  const bound = (): void => {
    if (held.text.length > 2 * keep) held.text = held.text.slice(0, keep);
    if (isLongName(held.name) || isLongName(held.piTarget)) nameTooLong();
    if (held.entity.length > MAX_ENTITY_LENGTH) {
      fail(`an entity reference is longer than ${count(MAX_ENTITY_LENGTH)} characters`);
    }
    if (held.attribList.length > limits.maxAttributes) tooManyAttributes();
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
    for (let at = 0; at < text.length; at += SLICE) {
      guard(() => parser.write(text.slice(at, at + SLICE)));
      bound();
    }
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
  // The counts at the top, where no suite is named already. gotestsum's `errors` there also counts
  // lines that the build wrote, so of a Go report only `failures` is compared.
  if (signs.rootTag === 'testsuites' && short.length === 0) {
    const { failures, errors } = signs.rootAttributes;
    const declared = declaredBy(failures) + (signs.goVersion ? 0 : declaredBy(errors));
    if (declared > shown) short.push({ suite: null, declared, shown });
  }
  return { signs, notes, short };
}
