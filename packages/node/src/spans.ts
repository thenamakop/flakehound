// A line of flakeverdict's own words and outside names, made safe for where it is shown.
import { codeSpan, cutText, forTerminal, type Span } from '@flakeverdict/core';

/** Cut only between words: a secret in a name is masked only where it is whole (design 9.3). */
function plain(name: string): string {
  const { text, cut } = cutText(name, 1000);
  return cut ? `${text || '(a name too long to show)'} …` : name;
}

/** A line of flakeverdict's own words and outside names, for a terminal or for Markdown. */
export const inTerminal = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : forTerminal(plain(s.name)))).join('');

export const inMarkdown = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : codeSpan(plain(s.name)))).join('');

/** The same with nothing escaped, for JSON. */
export const asText = (spans: readonly Span[]): string =>
  spans.map((s) => (typeof s === 'string' ? s : s.name)).join('');
