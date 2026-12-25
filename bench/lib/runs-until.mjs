// The median runs until a flaky test is first called `flaky` or `suspect` (design note, section 5).
// Reads detection.csv and writes runs-until.csv and runs-until.md beside the other tables.
// usage: node bench/lib/runs-until.mjs <results folder of a group> <tables folder>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseRaw } from './metrics.mjs';

const FLAKY = ['random-1', 'random-5', 'random-20', 'order', 'timing'];

/** A test never called comes after every run number. */
function median(firsts) {
  const runs = firsts
    .map((value) => (value === '' ? Number.POSITIVE_INFINITY : Number(value)))
    .sort((a, b) => a - b);
  const middle =
    (runs[Math.floor((runs.length - 1) / 2)] + runs[Math.ceil((runs.length - 1) / 2)]) / 2;
  return Number.isFinite(middle) ? String(middle) : 'not by 200';
}

/** `rows` of detection.csv: one test of one seed in one shape. */
export function runsUntil(rows, labels) {
  return ['a', 'b', 'c'].flatMap((shape) =>
    FLAKY.flatMap((category) => {
      const of = rows.filter((r) => r.shape === shape && labels[r.test] === category);
      if (of.length === 0) return [];
      const found = { shape, category, tests: of.length };
      for (const status of ['flaky', 'suspect']) {
        const firsts = of.map((r) => r[`first_${status}`]);
        found[`${status}_median`] = median(firsts);
        found[`${status}_not_by_200`] = firsts.filter((value) => value === '').length;
      }
      return [found];
    }),
  );
}

if (import.meta.main) {
  const [results, out] = process.argv.slice(2);
  if (!results || !out) throw new Error('usage: node bench/lib/runs-until.mjs <results> <tables>');
  const labels = JSON.parse(readFileSync(new URL('../labels.json', import.meta.url), 'utf8'));
  const found = runsUntil(parseRaw(readFileSync(join(results, 'detection.csv'), 'utf8')), labels);
  const head = Object.keys(found[0]);
  const csv = [head.join(','), ...found.map((r) => head.map((name) => r[name]).join(','))];
  const markdown = [
    '# Runs until first called',
    '',
    'Median, over all tests of a category and all seeds, of the run in which a test was first called. A run is one record of the history. A test never called counts as later than every run, and where the median falls on such a test it reads "not by 200". `suspect` counts only tests that were shown as `suspect` at some run: one that went straight to `flaky` is not among them.',
    '',
    '| Shape | Category | Tests | Median to `flaky` | Not `flaky` by 200 | Median to `suspect` | Not `suspect` by 200 |',
    `|${'---|'.repeat(7)}`,
    ...found.map((r) => `| ${head.map((name) => r[name]).join(' | ')} |`),
  ];
  writeFileSync(join(out, 'runs-until.csv'), `${csv.join('\n')}\n`);
  writeFileSync(join(out, 'runs-until.md'), `${markdown.join('\n')}\n`);
  console.log(`${found.length} rows written to ${out}`);
}
