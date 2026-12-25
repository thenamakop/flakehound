// What each tried value of a setting gives, beside the default, and what it costs.
// usage: node bench/lib/settings-tables.mjs <results folder of the settings group> <tables folder>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readSettings } from '../../packages/core/dist/analyze/settings.js';
import { accused, parseRaw, rightAnswer, score } from './metrics.mjs';
import { passes, TRIED, UNDECIDABLE } from './proposal.mjs';

const FLAKY = ['random-1', 'random-5', 'random-20', 'order', 'timing'];
const STATUS_RULES = ['flaky', 'flaky or suspect'];
const SHAPES = ['a', 'b', 'c'];

/** `rows` of one value at 200 runs of one shape, `first` of one value. */
export function costs(rows, first, labels, shape) {
  const stable = (matches) => {
    const of = rows.filter((r) => matches(labels[r.test]));
    return `${of.filter((r) => r.status === 'stable').length}/${of.length}`;
  };
  const broken = first
    .filter((r) => r.shape === shape && labels[r.test] === 'broken')
    .map((r) => (r.first_broken === '' ? Number.POSITIVE_INFINITY : Number(r.first_broken)));
  const spoken = (runs) => (Number.isFinite(runs) ? String(runs) : 'never');
  const [least, most] = [Math.min(...broken), Math.max(...broken)].map(spoken);
  return {
    stableCalledStable: stable((category) => category === 'stable'),
    flakyCalledStable: stable((category) => FLAKY.includes(category)),
    runsUntilBroken: least === most ? least : `${least} to ${most}`,
  };
}

/** The four views of the rule: each rule with and without outages, one entry for each seed. */
function views(rows, labels) {
  const seeds = [...Map.groupBy(rows, (row) => row.seed)].sort(([a], [b]) => a - b);
  return Object.fromEntries(
    STATUS_RULES.flatMap((rule) =>
      [true, false].map((outages) => [
        `${rule} ${outages}`,
        seeds.map(([, of]) => {
          const { precision, recall } = score(of, labels, rule, { outages });
          return { precision: precision.value, recall: recall.value };
        }),
      ]),
    ),
  );
}

const newlyAccused = (was, is, labels) =>
  STATUS_RULES.flatMap((rule) => {
    const before = new Map(accused(was, labels, rule).map((a) => [a.category, a.called]));
    return accused(is, labels, rule)
      .filter((a) => a.called > 0 && !before.get(a.category))
      .map((a) => a.category);
  });

/** What the rule says about one value. `was` and `is` are the rows of shape (b) at 200 runs. */
export function verdict(setting, value, was, is, labels) {
  if (UNDECIDABLE.includes(setting)) return 'not decided here';
  if (!passes(views(was, labels), views(is, labels), newlyAccused(was, is, labels))) {
    return 'keep the default';
  }
  // The benchmark has no healthy test with two separate breakages, so a lower value is blind.
  if (setting === 'suspectStreaks' && value < 3) return 'not proposed: its cost is not measured';
  return 'passes the rule';
}

const percent = (value) => (value === null || value === undefined ? '-' : (100 * value).toFixed(1));

const table = (head, lines) => [
  `| ${head.join(' | ')} |`,
  `|${'---|'.repeat(head.length)}`,
  ...lines.map((line) => `| ${line.join(' | ')} |`),
  '',
];

function written(rows, first, labels) {
  const key = (r) => `${r.setting}=${r.value}`;
  const rowsOf = Map.groupBy(rows, key);
  const firstOf = Map.groupBy(first, key);
  const at = (of, shape, runs) => of.filter((r) => r.shape === shape && r.runs === String(runs));
  const csv = ['setting,value,shape,runs,rule,outages,tp,fp,fn,precision,recall,f1'];
  for (const [name, of] of rowsOf) {
    const [setting, value] = name.split('=');
    for (const [where, group] of Map.groupBy(of, (r) => `${r.shape},${r.runs}`)) {
      for (const rule of STATUS_RULES) {
        for (const outages of [true, false]) {
          const found = score(group, labels, rule, { outages });
          const { tp, fp, fn } = found;
          const shares = [found.precision, found.recall, found.f1].map(
            (m) => m.value?.toFixed(4) ?? '',
          );
          const with_ = outages ? 'with' : 'without';
          csv.push([setting, value, where, rule, with_, tp, fp, fn, ...shares].join(','));
        }
      }
    }
  }

  const defaults = readSettings();
  const lines = [
    '# Settings, one at a time',
    '',
    'Seeds of the settings group, shape (b) at 200 runs unless said. Shares in percent, pooled over the seeds. "P", "R" and "F1" are precision, recall and F1. Each pair is with / without outages. The rule that decides is in `bench/lib/proposal.mjs`.',
    '',
  ];
  for (const [setting, tried] of Object.entries(TRIED)) {
    const main = [];
    const wrongly = [];
    const cost = [];
    for (const value of ['', ...tried]) {
      const name = value === '' ? 'default=' : `${setting}=${value}`;
      const settings = value === '' ? defaults : readSettings({ [setting]: value });
      const of = rowsOf.get(name);
      const found = at(of, 'b', 200);
      const label = value === '' ? `${defaults[setting]} (default)` : String(value);
      const numbers = STATUS_RULES.flatMap((rule) => {
        const [with_, without] = [true, false].map((outages) =>
          score(found, labels, rule, { outages }),
        );
        return [
          `${percent(with_.precision.value)} / ${percent(without.precision.value)}`,
          percent(with_.recall.value),
          `${percent(with_.f1.value)} / ${percent(without.f1.value)}`,
        ];
      });
      const { missed } = score(found, labels, 'flaky', { outages: true });
      const others = found.filter((r) => !FLAKY.includes(labels[r.test]));
      const right = others.filter(
        (r) => r.status === rightAnswer(labels[r.test], 'b', 200, settings),
      ).length;
      const says =
        value === ''
          ? ''
          : verdict(setting, value, at(rowsOf.get('default='), 'b', 200), found, labels);
      main.push([
        label,
        ...numbers,
        `${missed.broken} / ${missed.stable}`,
        `${right}/${others.length}`,
        says,
      ]);
      const [flaky, either] = STATUS_RULES.map((rule) => accused(found, labels, rule));
      wrongly.push([
        label,
        ...flaky.map((a, i) => `${a.called} / ${either[i].called} of ${a.units}`),
      ]);
      const each = SHAPES.map((shape) =>
        costs(at(of, shape, 200), firstOf.get(name), labels, shape),
      );
      cost.push([
        label,
        ...['stableCalledStable', 'flakyCalledStable', 'runsUntilBroken'].map((column) =>
          each.map((c) => c[column]).join(', '),
        ),
      ]);
    }
    const categories = accused(at(rowsOf.get('default='), 'b', 200), labels, 'flaky').map(
      (a) => a.category,
    );
    lines.push(`## \`${setting}\``, '');
    lines.push(
      ...table(
        [
          'Value',
          '`flaky` P',
          'R',
          'F1',
          '`flaky` or `suspect` P',
          'R',
          'F1',
          'Flaky called broken / stable',
          'Right answers',
          'Verdict',
        ],
        main,
      ),
    );
    lines.push('Wrongly accused (`flaky` / `flaky` or `suspect`):', '');
    lines.push(...table(['Value', ...categories], wrongly));
    lines.push('Cost, at 200 runs in shapes (a), (b), (c):', '');
    lines.push(
      ...table(
        [
          'Value',
          'Stable tests called `stable`',
          'Flaky tests called `stable`',
          'Runs until broken',
        ],
        cost,
      ),
    );
  }
  return { markdown: `${lines.join('\n')}\n`, csv: `${csv.join('\n')}\n` };
}

if (import.meta.main) {
  const [results, out] = process.argv.slice(2);
  if (!results || !out) {
    throw new Error('usage: node bench/lib/settings-tables.mjs <results> <tables>');
  }
  const labels = JSON.parse(readFileSync(new URL('../labels.json', import.meta.url), 'utf8'));
  const read = (name) => parseRaw(readFileSync(join(results, name), 'utf8'));
  const { markdown, csv } = written(read('settings.csv'), read('settings-detection.csv'), labels);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'settings.md'), markdown);
  writeFileSync(join(out, 'settings.csv'), csv);
  console.log(`written to ${out}`);
}
