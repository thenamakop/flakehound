// What the detector said, against what each test is. Reads bench/labels.json, as only analysis scripts do.
// usage: node bench/lib/metrics.mjs <raw.csv> <folder for the tables>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wilson } from '../../packages/core/dist/analyze/confidence.js';
import { readSettings } from '../../packages/core/dist/analyze/settings.js';
import { GROUPS, Refusal, shapes } from './schedule.mjs';
import { FIXED_AT, OUTAGE_COMMITS, REGRESSION } from './table.mjs';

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

const FLAKY = ['random-1', 'random-5', 'random-20', 'order', 'timing'];

/**
 * What a test of this category is to be called after `runs` records of a shape (design note,
 * section 2). Worked out from the schedule and the generator's table, not from the detector.
 */
export function rightAnswer(category, shape, runs, settings) {
  if (FLAKY.includes(category)) return 'flaky';
  const fails = ({ commit }) =>
    category === 'broken' ||
    (category === 'fixed' && commit < FIXED_AT) ||
    (category === 'regression' && commit >= REGRESSION[0] && commit <= REGRESSION[1]);
  const outage = ({ commit, draw }) =>
    category === 'outage' && draw === 1 && OUTAGE_COMMITS.includes(commit);
  // The sample: first run attempts, without outage failures (design 4.1).
  const sample = shapes(200)
    [shape].slice(0, runs)
    .filter((record) => record.attempt === 1 && !outage(record))
    .map(fails);
  const last = sample.slice(-settings.brokenAfter);
  if (last.length === settings.brokenAfter && last.every(Boolean)) return 'broken';
  const { confidence, failureRate } = settings;
  const needed = Math.ceil(Math.log(1 - confidence) / Math.log(1 - failureRate) - 1e-9);
  return sample.length - 1 - sample.lastIndexOf(true) >= needed ? 'stable' : 'insufficient data';
}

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

/** What counts as "called flaky": two sets of statuses, and the three simple rules. */
const RULES = {
  flaky: { label: '`flaky`', status: true, calls: (row) => row.status === 'flaky' },
  'flaky or suspect': {
    label: '`flaky` or `suspect`',
    status: true,
    calls: (row) => row.status === 'flaky' || row.status === 'suspect',
  },
  any: { label: 'failed at least once', calls: (row) => row.any === '1' },
  mixed: { label: 'passed and failed', calls: (row) => row.mixed === '1' },
  flip: { label: 'flip rate', calls: (row) => row.flip === '1' },
};
const MISSES = ['broken', 'stable', 'suspect', 'insufficient data'];

const categoryOf = (labels, test) => {
  if (!labels[test]) throw new Error(`no label for test ${test}`);
  return labels[test];
};

function count(rows, labels, rule, outages) {
  const found = { tp: 0, fp: 0, fn: 0, missed: Object.fromEntries(MISSES.map((m) => [m, 0])) };
  for (const row of rows) {
    const category = categoryOf(labels, row.test);
    if (!outages && category === 'outage') continue;
    const flaky = FLAKY.includes(category);
    if (RULES[rule].calls(row)) {
      found[flaky ? 'tp' : 'fp']++;
    } else if (flaky) {
      found.fn++;
      // A status that the rule calls is never a miss.
      if (row.status in found.missed) found.missed[row.status]++;
    }
  }
  return found;
}

/** Each measure as a share k of n, and what turns that share into the measure. */
const MEASURES = {
  precision: { of: ({ tp, fp }) => [tp, tp + fp], as: (share) => share },
  recall: { of: ({ tp, fn }) => [tp, tp + fn], as: (share) => share },
  // F1 is not a share, but J = TP / (TP + FP + FN) is, and F1 = 2J / (1 + J).
  f1: { of: ({ tp, fp, fn }) => [tp, tp + fp + fn], as: (share) => (2 * share) / (1 + share) },
};

/** Precision, recall and F1 of one rule, each with its interval and its lowest and highest seed. */
export function score(rows, labels, rule, { outages }) {
  const pooled = count(rows, labels, rule, outages);
  const seeds = [...Map.groupBy(rows, (row) => row.seed).values()].map((of) =>
    count(of, labels, rule, outages),
  );
  const measured = Object.entries(MEASURES).map(([name, { of, as }]) => {
    const [k, n] = of(pooled);
    if (n === 0) return [name, { value: null }];
    const { low, high } = wilson(k, n, 0.95);
    const each = seeds.map(of).filter(([, all]) => all > 0);
    const values = each.map(([some, all]) => as(some / all));
    const spread = { min: Math.min(...values), max: Math.max(...values) };
    return [name, { value: as(k / n), low: as(low), high: as(high), ...spread }];
  });
  return { ...pooled, ...Object.fromEntries(measured) };
}

/** For each category that must not be accused, how many of its tests the rule calls. */
export function accused(rows, labels, rule) {
  const byCategory = Map.groupBy(rows, (row) => categoryOf(labels, row.test));
  return CATEGORIES.filter((c) => !FLAKY.includes(c) && byCategory.has(c)).map((category) => {
    const of = byCategory.get(category);
    const called = of.filter(RULES[rule].calls).length;
    const { low, high } = wilson(called, of.length, 0.95);
    return { category, called, units: of.length, share: called / of.length, low, high };
  });
}

const NOTE = `Counts are pooled over the seeds: one unit is one test in one seed. Recall is over every flaky test, also one that never failed. "Without" outages leaves the outage tests out of the counts; the outage runs stay in the history. Intervals are Wilson intervals at 95% (for F1, those of TP / (TP + FP + FN) put through 2J / (1 + J)); beside each are the lowest and highest seed. They cover new random draws for this mix of tests. They don't cover another mix, other outage times or real projects. Stable, broken, fixed, regression and outage tests do the same in every seed, so the seeds are copies for them, and the outage tests are close to one event. Intervals marked † are too narrow for this reason.
`;

const percent = (share) => `${(100 * share).toFixed(1)}%`;

const cell = ({ value, low, high, min, max }, narrow) => {
  if (value === null) return 'not defined';
  const mark = narrow ? ' †' : '';
  return `${percent(value)} (${percent(low)} to ${percent(high)}; seeds ${percent(min)} to ${percent(max)})${mark}`;
};

const table = (head, lines) => [
  `| ${head.join(' | ')} |`,
  `|${'---|'.repeat(head.length)}`,
  ...lines.map((line) => `| ${line.join(' | ')} |`),
  '',
];

/** The tables of one shape and number of runs, pooled over the seeds. */
function section(rows, labels, shape, runs, settings, files) {
  const main = [];
  for (const [rule, { label, status }] of Object.entries(RULES)) {
    for (const outages of [true, false]) {
      const found = score(rows, labels, rule, { outages });
      const { tp, fp, fn, precision, recall, f1, missed } = found;
      const misses = status ? MISSES.map((m) => missed[m]) : MISSES.map(() => '');
      const numbers = [precision, recall, f1].flatMap((m) =>
        [m.value, m.low, m.high, m.min, m.max].map((n) => n?.toFixed(4) ?? ''),
      );
      const where = outages ? 'with' : 'without';
      files.main.push([shape, runs, rule, where, tp, fp, fn, ...numbers, ...misses].join(','));
      main.push([
        label,
        where,
        tp,
        fp,
        fn,
        cell(precision, outages),
        cell(recall, false),
        cell(f1, outages),
        status ? misses.join(' / ') : '',
      ]);
    }
  }
  const wrongly = new Map();
  for (const rule of Object.keys(RULES)) {
    for (const found of accused(rows, labels, rule)) {
      const { category, called, units, share, low, high } = found;
      const numbers = [share, low, high].map((n) => n.toFixed(4));
      files.accused.push([shape, runs, rule, category, called, units, ...numbers].join(','));
      if (!wrongly.has(category)) wrongly.set(category, [category]);
      wrongly.get(category).push(`${called}/${units} (${percent(low)} to ${percent(high)}) †`);
    }
  }
  const counted = matrix(rows, labels);
  const statuses = CATEGORIES.filter((category) => counted[category]).map((category) => {
    const found = counted[category];
    const counts = STATUSES.map((status) => found[status] ?? 0);
    const tests = counts.reduce((sum, n) => sum + n, 0);
    const right = found[rightAnswer(category, shape, runs, settings)] ?? 0;
    files.statuses.push([shape, runs, category, tests, ...counts, right].join(','));
    return [category, tests, ...counts, right];
  });
  return [
    `## Shape (${shape}), ${runs} runs: ${SHAPES[shape]}`,
    '',
    ...table(
      [
        'Rule',
        'Outages',
        'TP',
        'FP',
        'FN',
        'Precision',
        'Recall',
        'F1',
        'Missed as broken / stable / suspect / insufficient data',
      ],
      main,
    ),
    'Wrongly accused:',
    '',
    ...table(['Category', ...Object.values(RULES).map((r) => r.label)], [...wrongly.values()]),
    'Category against status:',
    '',
    ...table(['Category', 'Tests', ...STATUSES, 'right'], statuses),
  ].join('\n');
}

const MAIN_HEADER = [
  'shape,runs,rule,outages,tp,fp,fn',
  ...Object.keys(MEASURES).map((m) => `${m},${m}_low,${m}_high,${m}_seed_min,${m}_seed_max`),
  ...MISSES.map((m) => `missed_${m.replace(' ', '_')}`),
].join(',');

/** Every table, by the name of its file. Shape (b) at 200 runs comes first. */
export function tables(rows, labels, groups = GROUPS, settings = readSettings()) {
  oneGroup(rows, groups);
  const tabled = Map.groupBy(rows, (row) => `${row.shape} ${row.runs}`);
  const first = (key) => Number(key !== 'b 200');
  const keys = [...tabled.keys()].sort((a, b) => {
    const [shapeA, runsA] = a.split(' ');
    const [shapeB, runsB] = b.split(' ');
    return first(a) - first(b) || shapeA.localeCompare(shapeB) || runsA - runsB;
  });
  const files = {
    main: [MAIN_HEADER],
    accused: ['shape,runs,rule,category,called,units,share,low,high'],
    statuses: [`shape,runs,category,tests,${STATUSES.join(',')},right`],
  };
  const sections = keys.map((key) => {
    const [shape, runs] = key.split(' ');
    return section(tabled.get(key), labels, shape, Number(runs), settings, files);
  });
  const csv = (lines) => `${lines.join('\n')}\n`;
  return {
    'main.csv': csv(files.main),
    'accused.csv': csv(files.accused),
    'category-status.csv': csv(files.statuses),
    'results.md': `# Results\n\n${NOTE}\n${sections.join('\n')}`,
  };
}

if (import.meta.main) {
  const [raw, out, settings] = process.argv.slice(2);
  if (!raw || !out) throw new Error('usage: node bench/lib/metrics.mjs <raw.csv> <folder>');
  const labels = JSON.parse(readFileSync(new URL('../labels.json', import.meta.url), 'utf8'));
  const rows = parseRaw(readFileSync(raw, 'utf8'));
  const measured = settings ? readSettings(JSON.parse(settings)) : readSettings();
  let files;
  try {
    files = tables(rows, labels, GROUPS, measured);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    console.error(error.message);
    process.exit(2);
  }
  mkdirSync(out, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text);
  // The first table of all; the rest is in the files.
  console.log(files['results.md'].split('\n## ')[1].split('\nWrongly accused:')[0]);
}
