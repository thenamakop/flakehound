// What the detector said, against what each test is. The only reader of bench/labels.json.
// usage: node bench/lib/metrics.mjs <raw.csv> <folder for the tables>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GROUPS, Refusal } from './schedule.mjs';

const STATUSES = ['broken', 'flaky', 'suspect', 'insufficient data', 'stable'];
// The order of the design note.
const CATEGORIES = [
  'stable',
  'random-1',
  'random-5',
  'random-20',
  'order',
  'timing',
  'broken',
  'fixed',
  'regression',
  'outage',
];
const SHAPES = {
  a: 'one run per commit',
  b: 'plus a nightly run',
  c: 'every commit run twice',
};

/** The harness writes no field that holds a comma. */
export function parseRaw(text) {
  const [header, ...lines] = text.trim().split('\n');
  const names = header.split(',');
  return lines.map((line) => {
    const fields = line.split(',');
    return Object.fromEntries(names.map((name, i) => [name, fields[i]]));
  });
}

export function matrix(rows, labels) {
  const found = {};
  for (const { test, status } of rows) {
    const category = labels[test];
    if (!category) throw new Error(`no label for test ${test}`);
    found[category] ??= {};
    found[category][status] = (found[category][status] ?? 0) + 1;
  }
  return found;
}

/** The seeds that choose settings and the seeds that are reported never share a table. */
export function oneGroup(rows, groups = GROUPS) {
  const seeds = [...new Set(rows.map((row) => Number(row.seed)))];
  if (!Object.values(groups).some((group) => seeds.every((seed) => group.includes(seed)))) {
    throw new Refusal('the raw file holds seeds that are not all of one group');
  }
}

/** One table for each shape and number of runs, pooled over the seeds. */
export function tables(rows, labels, groups = GROUPS) {
  oneGroup(rows, groups);
  const tabled = Map.groupBy(rows, (row) => `${row.shape} ${row.runs}`);
  const keys = [...tabled.keys()].sort((a, b) => {
    const [shapeA, runsA] = a.split(' ');
    const [shapeB, runsB] = b.split(' ');
    return shapeA.localeCompare(shapeB) || runsA - runsB;
  });
  const csv = [`shape,runs,category,tests,${STATUSES.join(',')}`];
  const markdown = [];
  for (const key of keys) {
    const [shape, runs] = key.split(' ');
    const counted = matrix(tabled.get(key), labels);
    markdown.push(
      `### Shape (${shape}), ${runs} runs: ${SHAPES[shape]}`,
      '',
      `| Category | Tests | ${STATUSES.join(' | ')} |`,
      `|${'---|'.repeat(STATUSES.length + 2)}`,
    );
    for (const category of CATEGORIES) {
      const row = counted[category];
      if (!row) continue;
      const counts = STATUSES.map((status) => row[status] ?? 0);
      const tests = counts.reduce((sum, n) => sum + n, 0);
      csv.push([shape, runs, category, tests, ...counts].join(','));
      markdown.push(`| ${category} | ${tests} | ${counts.join(' | ')} |`);
    }
    markdown.push('');
  }
  return { csv: `${csv.join('\n')}\n`, markdown: markdown.join('\n') };
}

if (import.meta.main) {
  const [raw, out] = process.argv.slice(2);
  if (!raw || !out) throw new Error('usage: node bench/lib/metrics.mjs <raw.csv> <folder>');
  const labels = JSON.parse(readFileSync(new URL('../labels.json', import.meta.url), 'utf8'));
  const { csv, markdown } = tables(parseRaw(readFileSync(raw, 'utf8')), labels);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'category-status.csv'), csv);
  writeFileSync(join(out, 'category-status.md'), markdown);
  console.log(markdown);
}
