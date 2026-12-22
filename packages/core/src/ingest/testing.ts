// Helpers shared by the reader tests.
import { readFileSync } from 'node:fs';
import type { ParsedJob, ParseOptions, ReportSource, TestResult } from './model.js';
import { parseJUnit } from './parse.js';

export const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

export const report = (name: string, content: string | Uint8Array): ReportSource => ({
  name,
  data: [typeof content === 'string' ? bytes(content) : content],
});

export const parse = (xml: string, options?: ParseOptions): Promise<ParsedJob> =>
  parseJUnit([report('report.xml', xml)], options);

export const suite = (cases: string, name = 's'): string =>
  `<testsuite name="${name}">${cases}</testsuite>`;

/** A fixture written by a real runner, see its PROVENANCE.md. */
export const fixture = (path: string): ReportSource =>
  report(path, readFileSync(new URL(`../../test/fixtures/${path}`, import.meta.url)));

export const parseFixture = (path: string, options?: ParseOptions): Promise<ParsedJob> =>
  parseJUnit([fixture(path)], options);

/** `suite > classname > name`, or only the name when it is unique. */
export function find(job: ParsedJob, name: string): TestResult {
  const found = job.tests.filter((t) => t.id.name === name);
  const [first, ...rest] = found;
  if (!first || rest.length > 0) throw new Error(`${found.length} tests named ${name}`);
  return first;
}

export const outcomes = (test: TestResult): string[] =>
  (test.kind === 'single' ? test.attempts : test.results).map((a) => a.outcome);
