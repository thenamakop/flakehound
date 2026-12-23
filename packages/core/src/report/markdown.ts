// A report as Markdown, for a job summary or a pull request comment (design 9.3).
import { type Content, content, type Shown, type Span } from './content.js';
import { codeBlock, codeSpan, cutText } from './escape.js';

export type MarkdownForm = 'summary' | 'comment';

const LIMITS = {
  // GitHub allows 1 MiB per step.
  summary: { name: 1000, message: 2000, size: 1_000_000, measure: Buffer.byteLength },
  // GitHub's own limit is believed to be 65,536 characters; Phase 5 verifies it.
  comment: { name: 200, message: 0, size: 60_000, measure: (text: string) => text.length },
} as const;

function renderer(name: number) {
  return (spans: readonly Span[], inTable = false): string =>
    spans
      .map((span) => {
        if (typeof span === 'string') return inTable ? span.replaceAll('|', '\\|') : span;
        const { text, cut } = cutText(span.name, name);
        if (cut) return `${text ? `${codeSpan(text, inTable)} ` : ''}(${span.short ?? 'cut'})`;
        // Always code: even a plain word such as GH-1 becomes a link on GitHub.
        return codeSpan(span.name, inTable);
      })
      .join('');
}

/** The document with the first `keep` rows and items, with or without their messages. */
function written({ head, sections }: Content, form: MarkdownForm, keep: number, messages: boolean) {
  const limit = LIMITS[form];
  const line = renderer(limit.name);
  const out = ['## flakehound', '', ...head.map((spans) => `${line(spans)}  `)];
  let left = keep;
  let dropped = 0;
  for (const section of sections) {
    const rows = section.cells ?? [];
    const shownRows = rows.slice(0, left);
    left -= shownRows.length;
    const items = section.items.slice(0, left);
    left -= items.length;
    dropped += rows.length - shownRows.length + section.items.length - items.length;
    if (shownRows.length + items.length === 0) continue;
    out.push('', `### ${section.title}`, '');
    if (shownRows.length > 0) {
      const columns = section.columns as string[];
      out.push(`| ${columns.join(' | ')} |`, `|${' --- |'.repeat(columns.length)}`);
      for (const row of shownRows) {
        out.push(`| ${row.map((cell) => line(cell, true)).join(' | ')} |`);
      }
    }
    for (const item of items) {
      out.push(`- ${line(item.spans)}`);
      for (const detail of item.details ?? []) out.push(`  - ${line(detail)}`);
      if (!item.message || !messages || limit.message === 0) continue;
      const { text, cut } = cutText(item.message, limit.message);
      const note = cut ? (text ? '(truncated)' : '(message left out: too long to cut safely)') : '';
      // A blank line on each side ends the list, so the block can't be read as part of it.
      out.push('', ...(text ? [codeBlock(text)] : []), ...(note ? [note] : []), '');
    }
  }
  if (dropped > 0) out.push('', `and ${dropped.toLocaleString('en-US')} more`);
  return `${out.join('\n')}\n`;
}

export function renderMarkdown(shown: Shown, form: MarkdownForm = 'summary'): string {
  const document = content(shown);
  const { size, measure } = LIMITS[form];
  const fits = (text: string) => measure(text) <= size;
  const total = document.sections.reduce(
    (sum, s) => sum + s.items.length + (s.cells?.length ?? 0),
    0,
  );
  const full = written(document, form, total, true);
  if (fits(full)) return full;
  // Messages are left out first, then the least important rows.
  const bare = written(document, form, total, false);
  if (fits(bare)) return `${bare}\nmessages were left out because of the size limit\n`;
  let low = 0;
  let high = total;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (fits(written(document, form, middle, false))) low = middle;
    else high = middle - 1;
  }
  return written(document, form, low, false);
}
