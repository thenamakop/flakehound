// A line of flakeverdict's own words and outside names, made safe for where it is shown.
import { codeSpan, forTerminal, type Span } from '@flakeverdict/core';

const plain = (name: string): string => name.slice(0, 1000);

/** A line of flakeverdict's own words and outside names, for a terminal or for Markdown. */
export const inTerminal = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : forTerminal(plain(s.name)))).join('');

export const inMarkdown = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : codeSpan(plain(s.name)))).join('');

/** The same with nothing escaped, for JSON. */
export const asText = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : s.name)).join('');
