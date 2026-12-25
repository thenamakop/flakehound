import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { recallByRuns, wronglyAccused } from './charts.mjs';
import { parseRaw } from './metrics.mjs';

const at = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const read = (path) => readFileSync(at(path), 'utf8');
const attributes = (svg, name) =>
  [...svg.matchAll(new RegExp(`<[^>]*data-${name}="([^"]*)"[^>]*>`, 'g'))].map((found) => [
    found[1],
    Object.fromEntries([...found[0].matchAll(/ ([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])),
  ]);

test('a point stands as high as the share of its row', () => {
  const rows = [
    { shape: 'b', runs: '10', category: 'random-1', tests: '4', flaky: '0' },
    { shape: 'b', runs: '20', category: 'random-1', tests: '4', flaky: '2' },
    { shape: 'b', runs: '200', category: 'random-1', tests: '4', flaky: '4' },
    // Another shape, which is not drawn.
    { shape: 'c', runs: '200', category: 'random-1', tests: '4', flaky: '1' },
  ];
  const points = attributes(recallByRuns(rows), 'share');
  expect(points.map(([share]) => share)).toEqual(['0/4', '2/4', '4/4']);
  const [none, half, all] = points.map(([, a]) => Number(a['data-y']));
  expect(half).toBeCloseTo((none + all) / 2, 5);
  expect(all).toBeLessThan(none);
});

test('a bar is as long as the share that was accused', () => {
  const row = (rule, category, called) => ({
    shape: 'b',
    runs: '200',
    rule,
    category,
    called,
    units: '4',
  });
  const rows = [row('flaky', 'fixed', '0'), row('mixed', 'fixed', '4')];
  rows.push(row('flaky', 'outage', '2'), row('mixed', 'outage', '4'));
  rows.push(row('flip', 'outage', '1'));
  const bars = attributes(wronglyAccused(rows), 'bar');
  expect(bars.map(([bar]) => bar)).toEqual([
    'flaky fixed 0/4',
    'mixed fixed 4/4',
    'flaky outage 2/4',
    'mixed outage 4/4',
  ]);
  const [none, full, half] = bars.map(([, a]) => Number(a.width));
  expect([none, half]).toEqual([0, full / 2]);
});

// Never drawn or changed by hand: the files are what the script makes of the tracked tables.
test('the charts in docs/images are those of the reported tables', () => {
  const table = (name) => parseRaw(read(`bench/tables/reported/${name}`));
  expect(read('docs/images/recall-by-runs.svg')).toBe(recallByRuns(table('category-status.csv')));
  expect(read('docs/images/wrongly-accused.svg')).toBe(wronglyAccused(table('accused.csv')));
});
