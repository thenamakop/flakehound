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

// A subclass, not instance properties: on a plain SaxesParser an eighth handler makes parsing
// several times slower (ADR 0014).
class Parser extends SaxesParser {}

export async function readReport(
  source: ReportSource,
  limits: Limits,
  handlers: Handlers,
): Promise<Signs> {
  const parser = new Parser();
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

  const onText = (text: string): void => {
    if (!result) return;
    const room = limits.maxMessageLength - result.message.length - result.body.length;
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
  parser.on('opentag', (tag: SaxesTagPlain) => {
    const attributes = tag.attributes;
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
        const message = (attributes.message ?? '').slice(0, limits.maxMessageLength);
        result = {
          tag: tag.name,
          type: attributes.type ?? '',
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

  const decoder = new TextDecoder('utf-8', { fatal: true });
  for await (const chunk of source.data) parser.write(decoder.decode(chunk, { stream: true }));
  parser.write(decoder.decode());
  parser.close();
  return signs;
}
