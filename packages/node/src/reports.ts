// Finding and reading the report files of one job.
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, globSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import {
  type Dialect,
  isFailure,
  keyOf,
  type NewRecord,
  type NormalizeRule,
  type ParsedJob,
  parseJUnit,
  type Shown,
} from '@flakeverdict/core';

const fileStat = (path: string) => {
  try {
    const stat = statSync(path);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
};

/** A file that is named, or the files that a pattern matches: each once, in one order. */
export function findReports(patterns: readonly string[]): string[] {
  const found = new Set<string>();
  for (const pattern of patterns) {
    // A real name may hold brackets, which a pattern would read as a set of characters.
    const matches = fileStat(pattern) ? [pattern] : globSync(pattern).filter(fileStat);
    for (const match of matches) found.add(resolve(match));
  }
  return [...found].sort();
}

/** The names that were given as files and are not there. A pattern may well match nothing. */
export const missingFiles = (patterns: readonly string[]): string[] =>
  patterns.filter((p) => !/[*?[{]/.test(p) && !existsSync(p));

export const shownName = (path: string): string =>
  relative(process.cwd(), path).replaceAll('\\', '/');

export interface ReadReports {
  job: ParsedJob;
  /** Failure text by fingerprint, for the report to show. */
  messages: Map<string, string>;
  /** Of the file names and their bytes. */
  hash: string;
  /** When the newest report was written. */
  writtenAt: Date;
}

// ponytail: the text of the first 1,000 different failures is kept, which is more than any output
// shows in full. Raise it if a terminal report is found to miss messages.
const KEPT_MESSAGES = 1000;
const KEPT_LENGTH = 4096;

export interface ReadOptions {
  dialect?: Dialect | undefined;
  maxTests?: number | undefined;
  checkoutDir: string;
  rules: readonly NormalizeRule[];
}

export async function readReports(
  files: readonly string[],
  options: ReadOptions,
): Promise<ReadReports> {
  const hash = createHash('sha256');
  const messages = new Map<string, string>();
  let newest = 0;
  function* sources() {
    for (const file of files) {
      newest = Math.max(newest, fileStat(file)?.mtimeMs ?? 0);
      const name = shownName(file);
      hash.update(`${name}\n`);
      yield { name, data: bytes(file) };
    }
  }
  async function* bytes(file: string) {
    for await (const chunk of createReadStream(file)) {
      hash.update(chunk as Buffer);
      yield chunk as Buffer;
    }
  }
  const { dialect, maxTests, checkoutDir, rules } = options;
  const job = await parseJUnit(sources(), {
    checkoutDir,
    rules,
    ...(dialect ? { dialect } : {}),
    ...(maxTests ? { limits: { maxTests } } : {}),
    onFailure({ type, message, body }, fingerprint) {
      if (fingerprint === null || messages.has(fingerprint) || messages.size >= KEPT_MESSAGES) {
        return;
      }
      // Many runners repeat the message at the top of the body.
      const head =
        message && body.includes(message) ? '' : [type, message].filter(Boolean).join(': ');
      const text = [head, body].filter(Boolean).join('\n');
      // A copy: a slice would keep the whole text of the report alive.
      messages.set(fingerprint, Buffer.from(text.slice(0, KEPT_LENGTH)).toString());
    },
  });
  return { job, messages, hash: hash.digest('hex'), writtenAt: new Date(Math.floor(newest)) };
}

/** What the reader has to say about the files, in the words of design 11.4. */
export function readerWarnings(job: ParsedJob, dialectGiven: boolean): string[] {
  const warnings = job.warnings.map((w) => `${w.report}: ${w.message}`);
  const unknown = job.reports.filter((r) => r.dialect === 'generic').map((r) => r.report);
  if (!dialectGiven && unknown.length > 0) {
    const more = unknown.length > 1 ? `, and ${unknown.length - 1} more` : '';
    warnings.push(
      `runner not recognized, using general rules; set dialect to improve this (${unknown[0]}${more})`,
    );
  }
  return warnings;
}

/** What a report shows beside the report object: messages, problems and ambiguous results. */
export function shownWith(
  read: ReadReports,
  record: NewRecord,
  current: (id: string) => string,
): Omit<Shown, 'report'> {
  const messages = new Map<string, string>();
  const { tests } = record.record;
  for (const row of tests.kind === 'none' ? [] : tests.rows) {
    if (row.kind === 'skipped') continue;
    const attempts = row.kind === 'attempts' ? row.attempts : row.outcomes;
    const print = attempts.find(isFailure)?.fingerprint;
    const text = print ? read.messages.get(print) : undefined;
    if (text) messages.set(current(record.list[row.test] as string), text);
  }
  const ambiguous = new Map(
    read.job.tests.flatMap((t) =>
      t.kind === 'ambiguous'
        ? [[current(keyOf(t.id)), { results: t.results.length, files: t.files }] as const]
        : [],
    ),
  );
  const problems = read.job.problems.map(({ suite, name, failure }) => ({
    suite,
    name,
    message:
      failure.fingerprint === undefined
        ? (failure.message || failure.body).slice(0, 4096)
        : (read.messages.get(failure.fingerprint ?? '') ?? ''),
  }));
  const outcomes = read.job.tests.map((t) => (t.kind === 'single' ? t.reported : null));
  const run = {
    tests: outcomes.length,
    failed: read.job.tests.filter((t) =>
      t.kind === 'single' ? isFailure({ outcome: t.reported }) : t.results.some(isFailure),
    ).length,
    skipped: outcomes.filter((o) => o === 'skipped').length,
  };
  return { run, messages, ambiguous, problems };
}
