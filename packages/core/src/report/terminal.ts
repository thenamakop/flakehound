// A report as plain lines for a terminal or a CI log.
import { type Content, content, type Shown, type Span } from './content.js';
import { cutText, forTerminal, messageLines } from './escape.js';

const NAME_LENGTH = 1000;
const MESSAGE_LENGTH = 2000;

export interface TerminalOptions {
  /** Colors a status word, which is one of flakeverdict's own. */
  paint?: (status: string) => string;
}

const written = (spans: readonly Span[]): string =>
  spans
    .map((span) => {
      if (typeof span === 'string') return span;
      const { text, cut } = cutText(forTerminal(span.name), NAME_LENGTH);
      return cut ? `${text}... ${span.short ?? ''}`.trim() : text;
    })
    .join('');

export function renderTerminal(shown: Shown, options: TerminalOptions = {}): string {
  const { paint = (status) => status } = options;
  const { head, sections }: Content = content(shown);
  const lines = head.map(written);
  for (const section of sections) {
    lines.push('', `${section.title}:`);
    const rows = section.cells ?? [];
    for (const [status = [], name = [], detail = []] of rows) {
      lines.push(`  ${paint(written(status))}  ${written(name)}`, `      ${written(detail)}`);
    }
    for (const item of section.items) {
      lines.push(`  ${written(item.spans)}`);
      for (const detail of item.details ?? []) lines.push(`      ${written(detail)}`);
      if (!item.message) continue;
      const { text, cut } = cutText(item.message, MESSAGE_LENGTH);
      if (text) lines.push(...messageLines(text).map((line) => `      | ${line}`));
      if (cut) lines.push('      | (truncated)');
    }
  }
  return `${lines.join('\n')}\n`;
}
