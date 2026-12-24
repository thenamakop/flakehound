// The code of the HTML report's page. It is not imported by any bundle: `pnpm generate:page` turns
// this file into the text in `page.generated.ts`, so it may import types only.
// Text from the data is written with `textContent` and `append`, never as HTML.

export interface PageRun {
  runId: string;
  runAttempt: number;
  startedAt: string;
  commit: string | null;
}

export interface PageTest {
  status: string;
  name: string;
  detail: string;
  passes: number;
  failures: number;
  /** See `ReportTest.timeline`. */
  timeline: string;
}

export interface PageItem {
  text: string;
  details: string[];
  message?: string;
  note?: string;
}

export interface PageSection {
  title: string;
  items: PageItem[];
  /** Items shown before the button, whose words are `more`. Only the failures have it. */
  fold?: number;
  more?: string;
}

export interface PagePart {
  title: string;
  /** See `Content.answer`. */
  answer: { lead: { text: string; status: string }[]; rest: string } | null;
  about: string;
  head: string[];
  runs: PageRun[];
  sections: PageSection[];
  tests: PageTest[];
  /** Said in place of the table when there is nothing to draw it from. */
  empty: string | null;
  /** Rows and items that the size limit left out. */
  omitted: number;
}

export interface PageData {
  banner: string | null;
  notes: string[];
  parts: PagePart[];
  closing: string[];
}

export type SortKey = 'rank' | 'status' | 'name' | 'failures';

export interface Choice {
  text: string;
  statuses: ReadonlySet<string>;
  sort: SortKey;
  descending: boolean;
}

/** The rows that match, in the order asked for. `rank` is the order the report has them in. */
export function pick(tests: readonly PageTest[], choice: Choice): PageTest[] {
  const order = ['broken', 'flaky', 'suspect', 'insufficient data', 'stable'];
  const text = choice.text.trim().toLowerCase();
  const found = tests.filter(
    (test) =>
      choice.statuses.has(test.status) && (text === '' || test.name.toLowerCase().includes(text)),
  );
  const { sort } = choice;
  if (sort === 'rank') return choice.descending ? found.reverse() : found;
  const way = choice.descending ? -1 : 1;
  // Equal rows keep the order of the report, whichever way.
  return found.sort((a, b) => {
    if (sort === 'name') return way * (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    if (sort === 'status') return way * (order.indexOf(a.status) - order.indexOf(b.status));
    return way * (a.failures - b.failures);
  });
}

/** Room for a strip, in pixels, at this width of the window. */
export function stripRoom(viewport: number): number {
  return viewport >= 1100 ? 600 : viewport - 24;
}

export interface Strip {
  /** Runs drawn: the newest of them. */
  shown: number;
  pitch: number;
  width: number;
  /** One path for each kind of mark that occurs. */
  paths: { kind: string; d: string }[];
}

/** The marks of a timeline: a tick, a bar, a bar over a tick and a dashed bar. */
export function strip(timeline: string, room: number): Strip {
  const shown = Math.min(timeline.length, Math.max(1, Math.floor(room / 3)));
  const pitch = Math.min(12, Math.max(3, Math.floor(room / Math.max(1, shown))));
  const wide = Math.min(8, pitch - 1);
  const parts: Record<string, string> = { p: '', f: '', b: '', x: '' };
  const box = (x: number, y: number, height: number) => `M${x} ${y}h${wide}v${height}h-${wide}z`;
  [...timeline.slice(timeline.length - shown)].forEach((kind, i) => {
    const x = i * pitch;
    if (kind === 'p') parts.p += box(x, 14, 4);
    else if (kind === 'f') parts.f += box(x, 2, 16);
    else if (kind === 'b') parts.b += box(x, 2, 8) + box(x, 14, 4);
    else if (kind === 'x') parts.x += box(x, 2, 3) + box(x, 8, 3) + box(x, 14, 3);
  });
  const paths = Object.entries(parts)
    .filter(([, d]) => d !== '')
    .map(([kind, d]) => ({ kind, d }));
  return { shown, pitch, width: shown * pitch, paths };
}

export function page(): void {
  const data = JSON.parse(document.getElementById('data')?.textContent ?? '') as PageData;
  const root = document.getElementById('main') as HTMLElement;
  const SVG = 'http://www.w3.org/2000/svg';
  const words: Record<string, string> = {
    p: 'passed',
    f: 'failed',
    b: 'failed and passed',
    x: 'failed in a mass failure, not counted',
    '.': 'no result',
  };
  const statuses = ['broken', 'flaky', 'suspect', 'insufficient data', 'stable'];
  let room = stripRoom(document.documentElement.clientWidth);
  const tables: (() => void)[] = [];

  function make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    name?: string,
  ): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (name !== undefined) element.className = name;
    return element;
  }

  /** Text whose dates a line break does not cut in two. */
  function dated<T extends HTMLElement>(element: T, text: string): T {
    const [first = '', ...rest] = text.split(/(\d{4}-\d\d-\d\d)/);
    element.textContent = first;
    rest.forEach((part, i) => {
      element.append(i % 2 === 0 ? make('span', part, 'date') : part);
    });
    return element;
  }

  function drawing(test: PageTest): HTMLElement {
    const box = make('div', undefined, 'strip');
    const { shown, width, paths } = strip(test.timeline, room);
    const counted = (kinds: string) => [...test.timeline].filter((c) => kinds.includes(c)).length;
    const label = `${test.timeline.length} runs: ${counted('p')} passed, ${counted('fbx')} with a failure`;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', '18');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    for (const { kind, d } of paths) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('class', `mark-${kind}`);
      path.setAttribute('d', d);
      svg.append(path);
    }
    box.append(svg);
    if (shown < test.timeline.length) {
      box.append(make('span', `newest ${shown} of ${test.timeline.length} runs`, 'quiet'));
    }
    return box;
  }

  /** Every run of one test, newest first. Built when it is opened, and kept open in `opened`. */
  function history(test: PageTest, runs: PageRun[], opened: Set<PageTest>): HTMLElement {
    const details = make('details');
    details.append(make('summary', 'Every run'));
    let built = false;
    const build = () => {
      if (built) return;
      built = true;
      const table = make('table', undefined, 'runs');
      const head = make('tr');
      for (const title of ['Run', 'Attempt', 'Started', 'Commit', 'Result']) {
        const cell = make('th', title);
        cell.setAttribute('scope', 'col');
        head.append(cell);
      }
      table.append(head);
      for (let i = runs.length - 1; i >= 0; i--) {
        const run = runs[i] as PageRun;
        const line = make('tr');
        line.append(
          make('td', run.runId),
          make('td', String(run.runAttempt)),
          dated(make('td'), run.startedAt.slice(0, 16).replace('T', ' ')),
          make('td', run.commit?.slice(0, 7) ?? ''),
          make('td', words[test.timeline[i] as string] ?? ''),
        );
        table.append(line);
      }
      details.append(table);
    };
    details.addEventListener('toggle', () => {
      if (details.open) {
        opened.add(test);
        build();
      } else opened.delete(test);
    });
    if (opened.has(test)) {
      details.open = true;
      build();
    }
    return details;
  }

  function row(test: PageTest, runs: PageRun[], opened: Set<PageTest>): HTMLElement {
    const name = make('td', undefined, 'test');
    name.append(
      make('div', test.name, 'name'),
      dated(make('div', undefined, 'quiet'), test.detail),
      history(test, runs, opened),
    );
    const timeline = make('td', undefined, 'history');
    timeline.append(drawing(test));
    const line = make('tr');
    line.append(
      make('td', test.status, `status ${test.status.replace(' ', '-')}`),
      name,
      make('td', `${test.failures} of ${test.passes + test.failures}`, 'number'),
      timeline,
    );
    return line;
  }

  /** The table of one report with its own filter and sort. */
  function testTable(part: PagePart, first: number): HTMLElement {
    let limit = first;
    const shownStatuses = new Set(statuses);
    const choice: Choice = { text: '', statuses: shownStatuses, sort: 'rank', descending: false };
    const opened = new Set<PageTest>();
    const box = make('div');
    const count = make('p', '', 'quiet');
    count.setAttribute('role', 'status');
    const table = make('table', undefined, 'tests');
    const headRow = make('tr');
    const heads: { key: SortKey; cell: HTMLElement }[] = [];
    const columns: [string, SortKey | null][] = [
      ['Status', 'status'],
      ['Test', 'name'],
      ['Failed', 'failures'],
      ['History, oldest to newest', null],
    ];
    for (const [title, key] of columns) {
      const cell = make('th');
      cell.setAttribute('scope', 'col');
      if (key) {
        const button = make('button', title);
        button.type = 'button';
        button.addEventListener('click', () => {
          // Most failures first is what a reader wants from that column.
          choice.descending = choice.sort === key ? !choice.descending : key === 'failures';
          choice.sort = key;
          draw();
        });
        cell.append(button);
        heads.push({ key, cell });
      } else cell.textContent = title;
      headRow.append(cell);
    }
    const thead = make('thead');
    thead.append(headRow);
    const body = make('tbody');
    table.append(thead, body);
    const more = make('button', 'Show 100 more');
    const all = make('button', 'Show all');
    more.type = 'button';
    all.type = 'button';
    more.addEventListener('click', () => {
      limit += 100;
      draw();
    });
    all.addEventListener('click', () => {
      limit = part.tests.length;
      draw();
    });

    function draw(): void {
      const found = pick(part.tests, choice);
      count.textContent = `${found.length} of ${part.tests.length} tests`;
      for (const { key, cell } of heads) {
        const sorted = choice.descending ? 'descending' : 'ascending';
        cell.setAttribute('aria-sort', choice.sort === key ? sorted : 'none');
      }
      body.replaceChildren(...found.slice(0, limit).map((test) => row(test, part.runs, opened)));
      more.hidden = found.length <= limit;
      all.hidden = found.length <= limit;
    }

    tables.push(draw);
    draw();
    box.append(filters(part.tests, choice, shownStatuses, draw), count, table, more, all);
    return box;
  }

  function section({ title, items, fold, more }: PageSection): HTMLElement {
    const box = make('section');
    box.append(make('h3', title));
    const list = make('ul');
    const entry = (item: PageItem) => {
      const line = make('li');
      line.append(dated(make('div', undefined, 'text'), item.text));
      for (const detail of item.details) {
        line.append(dated(make('div', undefined, 'quiet'), detail));
      }
      if (item.message !== undefined) line.append(make('pre', item.message));
      if (item.note !== undefined) line.append(make('div', item.note, 'quiet'));
      list.append(line);
      return line;
    };
    const first = more === undefined ? items.length : (fold as number);
    items.slice(0, first).forEach(entry);
    box.append(list);
    if (more !== undefined) {
      const button = make('button', more);
      button.type = 'button';
      button.addEventListener('click', () => {
        const [next] = items.slice(first).map(entry);
        button.hidden = true;
        // The button is gone, so the keyboard goes on where the new items start.
        if (next) {
          next.tabIndex = -1;
          next.focus();
        }
      });
      box.append(button);
    }
    return box;
  }

  function filters(
    tests: readonly PageTest[],
    choice: Choice,
    shownStatuses: Set<string>,
    draw: () => void,
  ): HTMLElement {
    const box = make('fieldset');
    box.append(make('legend', 'Show tests'));
    const label = make('label', 'Name contains ');
    const input = make('input');
    input.type = 'search';
    input.name = 'name';
    input.addEventListener('input', () => {
      choice.text = input.value;
      draw();
    });
    label.append(input);
    box.append(label);
    for (const status of statuses) {
      const rows = tests.filter((test) => test.status === status).length;
      if (rows === 0) continue;
      const one = make('label');
      const tick = make('input');
      tick.type = 'checkbox';
      tick.name = 'status';
      tick.checked = true;
      tick.addEventListener('change', () => {
        if (tick.checked) shownStatuses.add(status);
        else shownStatuses.delete(status);
        draw();
      });
      one.append(tick, ` ${status} ${rows.toLocaleString('en-US')}`);
      box.append(one);
    }
    const reset = make('button', 'Most costly first');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      choice.sort = 'rank';
      choice.descending = false;
      draw();
    });
    box.append(reset);
    return box;
  }

  if (data.banner !== null) root.append(make('p', data.banner, 'banner'));
  root.append(make('h1', 'flakeverdict'));
  for (const note of data.notes) root.append(make('p', note));
  const many = data.parts.length > 1;
  if (many) {
    const nav = make('nav');
    nav.id = 'list';
    nav.setAttribute('aria-label', 'Environments');
    const list = make('ul');
    data.parts.forEach((part, i) => {
      const line = make('li');
      const link = make('a', part.title);
      link.href = `#env-${i + 1}`;
      line.append(link);
      if (part.answer) line.append(`: ${part.answer.lead.map((piece) => piece.text).join(', ')}`);
      list.append(line);
    });
    nav.append(list);
    root.append(nav);
  }
  const first = Math.max(5, Math.floor(100 / data.parts.length));
  data.parts.forEach((part, i) => {
    const box = make('section', undefined, 'part');
    box.id = `env-${i + 1}`;
    if (many) box.append(make('h2', part.title));
    if (part.answer) {
      const lead = make('p', undefined, 'answer');
      part.answer.lead.forEach(({ text, status }, n) => {
        if (n > 0) lead.append(', ');
        lead.append(make('span', text, status));
      });
      box.append(lead, make('p', part.answer.rest, 'quiet'));
    }
    box.append(dated(make('p'), part.about));
    for (const line of part.head) box.append(dated(make('p'), line));
    const lists = part.sections.map((one) => ({ one, built: section(one) }));
    for (const { one, built } of lists) {
      if (one.fold === undefined) continue;
      built.id = `failures-${i + 1}`;
      const link = make('a', `${one.title} (${one.items.length.toLocaleString('en-US')})`);
      link.href = `#${built.id}`;
      const line = make('p');
      line.append(link);
      box.append(line);
    }
    if (part.empty !== null) box.append(make('p', part.empty));
    if (part.tests.length > 0) {
      const legend =
        'Short tick: passed. Tall bar: failed. Bar over a tick: failed and passed. Dashed bar: mass failure, not counted. Gap: no result. The current run is not drawn.';
      box.append(make('h3', 'Tests'), make('p', legend, 'quiet'), testTable(part, first));
    }
    // After the table, with the warnings last.
    for (const { one, built } of lists) if (one.title !== 'Warnings') box.append(built);
    for (const { one, built } of lists) if (one.title === 'Warnings') box.append(built);
    if (part.omitted > 0) {
      box.append(make('p', `and ${part.omitted} more, left out because of the size limit`));
    }
    if (many) {
      const back = make('a', 'Back to the list');
      back.href = '#list';
      box.append(back);
    }
    root.append(box);
  });
  for (const note of data.closing) root.append(make('p', note, 'quiet'));
  const fit = () => {
    const now = stripRoom(document.documentElement.clientWidth);
    if (now === room) return;
    room = now;
    for (const draw of tables) draw();
  };
  window.addEventListener('resize', fit);
  // A scrollbar that the finished page brought takes room that the strips were drawn for.
  fit();
}
