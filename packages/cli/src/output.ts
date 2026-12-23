// Everything the command line writes. Report text reaches a CI log only between the lines that
// stop GitHub from reading workflow commands in it (design 9.3).
import { randomUUID } from 'node:crypto';
import { fstatSync, writeFileSync } from 'node:fs';
import { styleText } from 'node:util';
import { codeSpan, cutText, forTerminal, type Span } from '@flakeverdict/core';
import { UsageError } from '@flakeverdict/node';

const redirectedToFile = (fd: number): boolean => {
  try {
    return fstatSync(fd).isFile();
  } catch {
    return false;
  }
};

/** A file is not read for commands, and must hold nothing but the output itself. */
function write(stream: NodeJS.WriteStream & { fd: number }, text: string): void {
  if (process.env.GITHUB_ACTIONS !== 'true' || redirectedToFile(stream.fd)) {
    stream.write(text);
    return;
  }
  const token = randomUUID();
  stream.write(`::stop-commands::${token}\n${text}::${token}::\n`);
}

export const print = (text: string): void => write(process.stdout, text);

/** One line about what happened. It may quote a report, so it is cut and made visible. */
export function note(message: string): void {
  const { text, cut } = cutText(message, 2000);
  write(process.stderr, `flakeverdict: ${forTerminal(text)}${cut ? ' (cut)' : ''}\n`);
}

/** The end of what the user's own command wrote, to show why nothing could be read. */
export function noteCommandOutput(output: string): void {
  const lines = output.trimEnd().split(/\r?\n/).slice(-20);
  const shown = lines.map((line) => `  ${forTerminal(line)}\n`).join('');
  write(process.stderr, `flakeverdict: the command wrote:\n${shown}`);
}

function toFile(path: string, text: string): void {
  try {
    writeFileSync(path, text);
  } catch (error) {
    throw new UsageError(`could not write ${path}: ${(error as Error).message}`);
  }
}

/** The result of a command, to stdout or to `--out`. */
export function emit(text: string, out: string | undefined): void {
  if (out === undefined) print(text);
  else toFile(out, text);
}

/**
 * JSON is not put between the `stop-commands` lines, so that a program can read it. No line of it
 * can start with `::`, and `##[`, which starts a command anywhere in a line, is written with an
 * escape.
 */
export function emitJson(value: unknown, out: string | undefined): void {
  const text = `${JSON.stringify(value, null, 2).replaceAll('##[', '##\\u005b')}\n`;
  if (out === undefined) process.stdout.write(text);
  else toFile(out, text);
}

const plain = (name: string): string => name.slice(0, 1000);

/** A line of flakeverdict's own words and outside names, for a terminal or for Markdown. */
export const inTerminal = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : forTerminal(plain(s.name)))).join('');

export const inMarkdown = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : codeSpan(plain(s.name)))).join('');

/** The same with nothing escaped, for JSON. */
export const asText = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : s.name)).join('');

const COLORS = {
  broken: 'red',
  flaky: 'yellow',
  suspect: 'magenta',
} as const;

export const paint =
  (color: boolean) =>
  (status: string): string => {
    const name = (COLORS as Record<string, (typeof COLORS)[keyof typeof COLORS]>)[status];
    return color && name ? styleText(name, status, { stream: process.stdout }) : status;
  };
