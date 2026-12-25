// The two charts of docs/EVALUATION.md, drawn from the tracked tables of the reported seeds.
// usage: node bench/lib/charts.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseRaw } from './metrics.mjs';

const WIDTH = 720;
const RUNS = [10, 20, 50, 100, 200];

// Each chart carries its own background, so it reads the same on a light and on a dark page.
// Colour is never alone: every series also has its own dash and marker, or a hatch.
const STYLE = `<style>
svg { --surface: #ffffff; --ink: #191919; --muted: #666666; --grid: #e4e4e4; --s1: #257de0; --s2: #f47230; --s3: #00b894; }
@media (prefers-color-scheme: dark) { svg { --surface: #191919; --ink: #efefef; --muted: #9c9c9c; --grid: #3a3a3a; --s1: #338ced; --s2: #e76624; --s3: #00a888; } }
text { font: 13px system-ui, -apple-system, "Segoe UI", sans-serif; fill: var(--ink); }
.title { font-size: 15px; font-weight: 600; }
.muted { fill: var(--muted); }
.grid { stroke: var(--grid); stroke-width: 1; }
.surface { fill: var(--surface); }
.s1 { fill: var(--s1); } .s2 { fill: var(--s2); } .s3 { fill: var(--s3); }
.line { fill: none; stroke-width: 2; }
.l1 { stroke: var(--s1); } .l2 { stroke: var(--s2); stroke-dasharray: 9 5; } .l3 { stroke: var(--s3); stroke-dasharray: 2 4; }
.hatch { stroke: var(--surface); stroke-width: 2; }
</style>`;

const round = (value) => Math.round(value * 100) / 100;
const text = (x, y, content, extra = '') =>
  `<text x="${round(x)}" y="${round(y)}"${extra}>${content}</text>`;

const page = (height, title, description, body) =>
  [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${title}</title>`,
    `<desc id="desc">${description}</desc>`,
    STYLE,
    `<rect class="surface" width="${WIDTH}" height="${height}" rx="6"/>`,
    ...body,
    '</svg>',
    '',
  ].join('\n');

const LINES = [
  { category: 'random-20', name: 'fails 20% of runs', short: '20%', n: 1 },
  { category: 'random-5', name: 'fails 5% of runs', short: '5%', n: 2 },
  { category: 'random-1', name: 'fails 1% of runs', short: '1%', n: 3 },
];

const MARKERS = {
  1: (x, y) => `<circle cx="${x}" cy="${y}" r="4.5"`,
  2: (x, y) => `<rect x="${round(x - 4)}" y="${round(y - 4)}" width="8" height="8"`,
  3: (x, y) => `<path d="M ${x} ${round(y - 5.5)} l 5 9 h -10 z"`,
};

/** Share of the random-failure tests called `flaky`, shape (b), by the number of runs. */
export function recallByRuns(rows) {
  const left = 60;
  const right = 690;
  const top = 78;
  const bottom = 350;
  const x = (runs) =>
    round(left + (Math.log(runs / RUNS[0]) / Math.log(RUNS.at(-1) / RUNS[0])) * (right - left));
  const y = (share) => round(bottom - share * (bottom - top));
  const title = 'Flaky tests called flaky, by number of runs';
  const body = [
    text(20, 26, title, ' class="title"'),
    text(
      20,
      46,
      'Shape (b), seeds 201 to 205. Tests with a random failure rate.',
      ' class="muted"',
    ),
  ];
  for (const share of [0, 0.25, 0.5, 0.75, 1]) {
    body.push(`<line class="grid" x1="${left}" x2="${right}" y1="${y(share)}" y2="${y(share)}"/>`);
    body.push(text(left - 8, y(share) + 4, `${100 * share}%`, ' class="muted" text-anchor="end"'));
  }
  for (const runs of RUNS) {
    body.push(text(x(runs), bottom + 20, runs, ' class="muted" text-anchor="middle"'));
  }
  body.push(
    text(
      (left + right) / 2,
      bottom + 40,
      'runs (log scale)',
      ' class="muted" text-anchor="middle"',
    ),
  );
  const described = [];
  for (const [index, line] of LINES.entries()) {
    const points = rows
      .filter((r) => r.shape === 'b' && r.category === line.category)
      .map((r) => ({ runs: Number(r.runs), called: Number(r.flaky), tests: Number(r.tests) }))
      .sort((a, b) => a.runs - b.runs);
    if (points.length === 0) continue;
    const at = points.map((p) => [x(p.runs), y(p.called / p.tests)]);
    body.push(
      `<polyline class="line l${line.n}" points="${at.map((p) => p.join(',')).join(' ')}"/>`,
    );
    for (const [i, p] of points.entries()) {
      const [px, py] = at[i];
      body.push(
        `${MARKERS[line.n](px, py)} class="s${line.n}" data-share="${p.called}/${p.tests}" data-y="${py}"/>`,
      );
      // Named where the lines are furthest apart.
      if (p.runs === 20) {
        body.push(text(px - 8, py - 8, line.short, ' text-anchor="end"'));
      }
    }
    const keyY = 278 + index * 20;
    body.push(`<line class="line l${line.n}" x1="520" x2="556" y1="${keyY}" y2="${keyY}"/>`);
    body.push(`${MARKERS[line.n](538, keyY)} class="s${line.n}"/>`);
    body.push(text(564, keyY + 4, line.name));
    const last = points.at(-1);
    described.push(`${line.name}: ${last.called} of ${last.tests} by run ${last.runs}`);
  }
  return page(410, title, `Shape (b), seeds 201 to 205. ${described.join('; ')}.`, body);
}

const CATEGORIES = ['stable', 'broken', 'fixed', 'regression', 'outage'];
const RULES = [
  { rule: 'flaky', name: 'flaky (flakeverdict)', fill: 'class="s1"' },
  { rule: 'mixed', name: 'passed and failed (simple rule)', fill: 'fill="url(#hatch)"' },
];

/** Tests that must not be accused, by category: `flaky` beside "passed and failed". */
export function wronglyAccused(rows) {
  const left = 190;
  const full = 390;
  const top = 118;
  const title = 'Wrongly accused results, by category';
  const body = [
    '<defs><pattern id="hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect class="s2" width="6" height="6"/><line class="hatch" x1="0" y1="0" x2="0" y2="6"/></pattern></defs>',
    text(20, 26, title, ' class="title"'),
    text(
      20,
      46,
      'Shape (b), 200 runs, seeds 201 to 205. Outages included.',
      ' class="muted"',
    ),
    text(20, 64, 'A bar is the share of its category. Shorter is better.', ' class="muted"'),
  ];
  for (const [i, { name, fill }] of RULES.entries()) {
    const at = 20 + i * 180;
    body.push(`<rect ${fill} x="${at}" y="78" width="14" height="14" rx="2"/>`);
    body.push(text(at + 20, 90, name));
  }
  const described = [];
  let drawn = 0;
  for (const category of CATEGORIES) {
    const found = RULES.map(({ rule, fill }) => ({
      fill,
      rule,
      row: rows.find(
        (r) => r.shape === 'b' && r.runs === '200' && r.rule === rule && r.category === category,
      ),
    })).filter(({ row }) => row);
    if (found.length === 0) continue;
    const start = top + drawn * 52;
    drawn++;
    body.push(text(left - 10, start + 14, category, ' text-anchor="end"'));
    body.push(
      text(
        left - 10,
        start + 29,
        `${found[0].row.units} results`,
        ' class="muted" text-anchor="end"',
      ),
    );
    for (const [i, { rule, fill, row }] of found.entries()) {
      const width = round((Number(row.called) / Number(row.units)) * full);
      const at = start + i * 18;
      body.push(
        `<rect ${fill} data-bar="${rule} ${category} ${row.called}/${row.units}" x="${left}" y="${at}" width="${width}" height="16" rx="2"/>`,
      );
      body.push(text(left + width + 8, at + 13, `${row.called} of ${row.units}`));
    }
    described.push(
      `${category}: ${found.map(({ rule, row }) => `${rule === 'mixed' ? 'passed and failed' : rule} ${row.called} of ${row.units}`).join(', ')}`,
    );
  }
  const height = top + drawn * 52 + 10;
  body.push(`<line class="grid" x1="${left}" x2="${left}" y1="${top - 6}" y2="${height - 16}"/>`);
  return page(
    height,
    title,
    `Shape (b), 200 runs, seeds 201 to 205. ${described.join('; ')}.`,
    body,
  );
}

if (import.meta.main) {
  const root = new URL('../../', import.meta.url);
  const table = (name) =>
    parseRaw(readFileSync(new URL(`bench/tables/reported/${name}`, root), 'utf8'));
  const images = new URL('docs/images/', root);
  mkdirSync(images, { recursive: true });
  writeFileSync(new URL('recall-by-runs.svg', images), recallByRuns(table('category-status.csv')));
  writeFileSync(new URL('wrongly-accused.svg', images), wronglyAccused(table('accused.csv')));
  console.log(`written to ${fileURLToPath(images)}`);
}
