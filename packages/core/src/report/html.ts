// A report as one HTML file that needs no network (design 9.3, 9.4 and 10.5). Text from outside is
// only ever in the JSON block, which the page writes with `textContent`.
import { createHash } from 'node:crypto';
import { content, type Shown, type Span, showAll } from './content.js';
import { cutNote, cutText, forPage } from './escape.js';
import { PAGE_SCRIPT } from './page.generated.js';
import type { PageData, PageItem, PagePart } from './page.js';
import { STYLE } from './style.js';

const LIMITS = {
  name: 1000,
  message: 2000,
  /** Bytes of all messages together, and of the file (design 10.5, *tunable*). */
  messages: 1_000_000,
  file: 2_000_000,
  /** Run attempts of one report on its run axis: far above the raw window of 200 runs. */
  runs: 1000,
  /** Run attempts of all reports together, so that a large matrix fits the file. */
  allRuns: 5000,
  /** No file of that size holds more rows and items, so a larger page is never written out. */
  rows: 20_000,
};

/** Text of a history file in a table cell. */
const brief = (text: string, length: number): string => forPage(text).slice(0, length);

export const BANNER = "contains raw failure messages; don't publish this file";

const NO_HISTORY =
  'No history yet. The timeline and the ranking need results of earlier runs: give --history <file>.';

export interface HtmlOptions {
  /** Failure messages, and names that may hold failure text (design 9.4). Default: true. */
  messages?: boolean;
  /** flakeverdict's own words that are not about this run: the end of the page. */
  closing?: readonly string[];
}

const written = (spans: readonly Span[]): string =>
  spans
    .map((span) => {
      if (typeof span === 'string') return span;
      const { text, cut } = cutText(forPage(span.name), LIMITS.name);
      return cut ? `${text} … ${span.short ?? '(cut)'}`.trim() : text;
    })
    .join('');

/** One report as the page shows it, without any limit on its rows. */
function partOf(shown: Shown, messages: boolean, maxRuns: number): PagePart {
  const { report } = shown;
  const { head, history, sections, answer, about } = content(shown);
  const out: PagePart = {
    title: written([{ name: report.jobKey.environment }]),
    answer,
    about: written(about),
    // The first line is said by `about`, and the history counts by the count lines.
    head: head
      .slice(1)
      .filter((line) => line !== history)
      .map(written),
    runs: report.runs.slice(-maxRuns).map((run) => ({
      ...run,
      runId: brief(run.runId, 40),
      startedAt: brief(run.startedAt, 40),
      commit: run.commit === null ? null : brief(run.commit, 12),
    })),
    sections: [],
    tests: [],
    empty: report.window.records === 0 ? NO_HISTORY : null,
    omitted: 0,
  };
  for (const section of sections) {
    if (section.cells) {
      out.tests = section.cells.map(([status = [], name = [], detail = []], i) => {
        const { passes, failures, timeline } = report.tests[i] as Shown['report']['tests'][number];
        return {
          status: written(status),
          name: written(name),
          detail: written(detail),
          passes,
          failures,
          timeline: timeline.slice(-maxRuns),
        };
      });
      continue;
    }
    const items = section.items.map((item): PageItem => {
      const spans = messages ? item.spans : (item.inComment ?? item.spans);
      const made: PageItem = { text: written(spans), details: (item.details ?? []).map(written) };
      if (messages && item.message) {
        const { text, cut } = cutText(item.message, LIMITS.message);
        if (text) made.message = forPage(text);
        if (cut) made.note = cutNote(text);
      }
      return made;
    });
    const { title, fold } = section;
    out.sections.push({ title, items, ...(fold === undefined ? {} : { fold }) });
  }
  const older = report.runs.length - out.runs.length;
  if (older > 0) out.head.push(`${older.toLocaleString('en-US')} older runs are not drawn`);
  return out;
}

/** Messages in the order of the page, until their limit (design 10.5). Says how many are not in. */
function limitMessages(parts: PagePart[]): number {
  let used = 0;
  let out = 0;
  for (const part of parts) {
    for (const { items } of part.sections) {
      for (const item of items) {
        if (item.message === undefined) continue;
        used += Buffer.byteLength(item.message);
        if (used <= LIMITS.messages) continue;
        delete item.message;
        delete item.note;
        out++;
      }
    }
  }
  return out;
}

/** The first `keep` rows and items; a later report loses its own first, as in the Markdown. */
function cut(parts: readonly PagePart[], keep: number): PagePart[] {
  let left = keep;
  return parts.map((part) => {
    let omitted = 0;
    const take = <T>(all: T[]): T[] => {
      const some = all.slice(0, left);
      left -= some.length;
      omitted += all.length - some.length;
      return some;
    };
    const sections = part.sections.map((section) => {
      const items = take(section.items);
      const folded = section.fold !== undefined && items.length > section.fold;
      return { ...section, items, ...(folded ? { more: showAll(items.length) } : {}) };
    });
    const tests = take(part.tests);
    return { ...part, sections: sections.filter((s) => s.items.length > 0), tests, omitted };
  });
}

const json = (value: unknown): string =>
  JSON.stringify(value).replace(
    /[<>&\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );

const hash = (text: string): string =>
  `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

function document(data: PageData, plain: string): string {
  const policy = `default-src 'none'; script-src ${hash(PAGE_SCRIPT)}; style-src ${hash(STYLE)}; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>flakeverdict report</title>
<style>${STYLE}</style>
</head>
<body>
<a class="skip" href="#main">Skip to the report</a>
<main id="main"></main>
<noscript>${plain}</noscript>
<script type="application/json" id="data">${json(data)}</script>
<script>${PAGE_SCRIPT}</script>
</body>
</html>
`;
}

/** Several reports, one for each job key, make one page. `notes` are flakeverdict's own words. */
export function renderHtml(
  shown: Shown | readonly Shown[],
  options: HtmlOptions = {},
  notes: readonly string[] = [],
): string {
  const { messages = true, closing = [] } = options;
  const all = [shown].flat();
  // The quarantine file is the repository's, so it is listed once.
  const listed = all.findIndex((one) => one.quarantine);
  const maxRuns = Math.min(LIMITS.runs, Math.ceil(LIMITS.allRuns / all.length));
  const parts = all.map((one, i) => {
    const { quarantine, ...rest } = one;
    return partOf(i === listed ? one : rest, messages, maxRuns);
  });
  const holdsText = parts.some((p) => p.sections.some((s) => s.items.some((i) => i.message)));
  const named = messages && all.some((one) => (one.problems?.length ?? 0) > 0);
  const dropped = limitMessages(parts);
  const about = [
    // A note can name a job or an environment.
    ...notes.map((note) => forPage(note).slice(0, LIMITS.message)),
    ...(dropped > 0 ? [`messages of ${dropped.toLocaleString('en-US')} failures left out`] : []),
  ];
  const ending = closing.map((note) => forPage(note).slice(0, LIMITS.message));
  // Without the script: numbers and fixed words only.
  const plain = [
    '<p>This report needs JavaScript. Without it: <code>flakeverdict analyze --format md</code>.</p>',
    ...all.map(({ report }, i) => {
      const counts = Object.entries(report.counts.byStatus).map(([status, n]) => `${n} ${status}`);
      return `<p>Report ${i + 1}: ${counts.join(', ')}.</p>`;
    }),
  ].join('');
  const banner = holdsText || named ? BANNER : null;
  const written = (keep: number) =>
    document({ banner, notes: about, parts: cut(parts, keep), closing: ending }, plain);
  const given = parts.reduce(
    (sum, p) => sum + p.tests.length + p.sections.reduce((n, s) => n + s.items.length, 0),
    0,
  );
  const total = Math.min(given, LIMITS.rows);
  const fits = (text: string) => Buffer.byteLength(text) <= LIMITS.file;
  const full = written(total);
  if (fits(full)) return full;
  let low = 0;
  let high = total;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (fits(written(middle))) low = middle;
    else high = middle - 1;
  }
  return written(low);
}
