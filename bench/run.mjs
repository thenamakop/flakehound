// The benchmark: the suites with JUnit output, the records as CI writes them, and what the
// detector says about each test. The metrics script alone then compares that with the labels.
// usage: node bench/run.mjs (--quick | --group settings|reported) [--analyze-only] [--seeds 1,2]
//        [--out <folder>] [--concurrency <n>] [--exec <script that stands in for the suites>]
//        [--sweep]
// `--exec` needs `--out`. `--group reported` needs a committed bench/frozen-settings.json.
// `--sweep` varies one setting at a time on the stored executions of the settings group.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { readSettings } from '../packages/core/dist/analyze/settings.js';
import { checkExecution } from './check.mjs';
import { execute, prepare } from './exec.mjs';
import { WORKERS } from './generate.mjs';
import { measure } from './lib/measure.mjs';
import { TRIED } from './lib/proposal.mjs';
import { historyOf, readExecution, recordOf } from './lib/records.mjs';
import { executionsOf, GROUPS, Refusal, seedsFor, shapes } from './lib/schedule.mjs';
import { folderOf, inParallel, isComplete, obtain, RUNNERS } from './lib/store.mjs';
import { TESTS } from './lib/table.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const results = join(here, 'results');
const { values } = parseArgs({
  options: {
    quick: { type: 'boolean', default: false },
    'analyze-only': { type: 'boolean', default: false },
    sweep: { type: 'boolean', default: false },
    out: { type: 'string' },
    group: { type: 'string' },
    seeds: { type: 'string' },
    concurrency: { type: 'string' },
    exec: { type: 'string' },
  },
});
const { quick, group } = values;

/** The file as it is committed: an uncommitted one freezes nothing. */
function committed(name) {
  try {
    const options = { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    return execFileSync('git', ['show', `HEAD:bench/${name}`], options);
  } catch {
    return null;
  }
}

// Everything that can refuse a run comes before anything that runs.
function allowed() {
  try {
    if (values.exec && !values.out) {
      throw new Refusal(
        '--exec needs --out, so that a stand-in report is never taken for a real one',
      );
    }
    const found = seedsFor({
      group,
      quick,
      sweep: values.sweep,
      seeds: values.seeds?.split(',').map(Number),
      frozen: group === 'reported' ? committed('frozen-settings.json') : null,
    });
    return { seeds: found.seeds, settings: readSettings(found.settings) };
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}
const { seeds, settings } = allowed();
const out = values.out ? resolve(values.out) : join(results, quick ? 'quick' : group);
const records = quick ? 20 : 200;
const points = [10, 20, 50, 100, 200].filter((n) => n <= records);
// A sweep reads what a full run has left.
const stored = values['analyze-only'] || values.sweep;

// Each execution uses one core, so half of them stay free.
const half = Math.max(1, Math.floor(availableParallelism() / 2));
const limit = Math.min(WORKERS, half, Number(values.concurrency ?? half));
const expected = Object.fromEntries(
  RUNNERS.map((runner) => [runner, TESTS.filter((t) => t.runner === runner).length]),
);

const suites = join(out, 'suites');
if (!values.exec && !stored) await prepare(suites);
const run = values.exec
  ? (folder, { seed, commit, draw }) =>
      promisify(execFile)(process.execPath, [values.exec, folder], {
        env: { ...process.env, BENCH_SEED: seed, BENCH_COMMIT: commit, BENCH_DRAW: draw },
      })
  : (folder, execution, worker) => execute(folder, execution, { suites, worker });

const began = performance.now();
const seconds = () => Math.round((performance.now() - began) / 1000);
const needed = executionsOf(records);
const raw = ['seed,shape,runs,test,status,any,mixed,flip'];
const detection = ['seed,shape,test,first_failed,first_flaky,first_suspect'];
const rowOf = (seed, shape, r) =>
  [seed, shape, r.runs, r.test, r.status, r.any, r.mixed, r.flip].join(',');

// The measured settings, and then each of the tried values in place of one of them.
const variants = [{ setting: 'default', value: '', settings }];
for (const [setting, tried] of Object.entries(TRIED)) {
  for (const value of tried) {
    variants.push({ setting, value, settings: readSettings({ ...settings, [setting]: value }) });
  }
}
const swept = [`setting,value,${raw[0]}`];
const sweptFirst = [`setting,value,${detection[0]},first_broken`];
function sweep(seed, histories) {
  for (const variant of variants) {
    const { setting, value } = variant;
    for (const { shape, history } of histories) {
      const { rows, first } = measure(history, [50, 200], variant.settings);
      for (const r of rows) swept.push(`${setting},${value},${rowOf(seed, shape, r)}`);
      for (const f of first) {
        const found = [seed, shape, f.test, f.failed, f.flaky, f.suspect, f.broken];
        sweptFirst.push([setting, value, ...found].join(','));
      }
    }
  }
}
mkdirSync(join(out, 'records'), { recursive: true });

for (const seed of seeds) {
  if (stored) {
    const missing = needed.filter((e) => !isComplete(folderOf(out, { seed, ...e }), expected));
    if (missing.length > 0) throw new Error(`seed ${seed}: ${missing.length} executions missing`);
  }
  await inParallel(needed, limit, (execution, worker) =>
    obtain({ seed, ...execution }, { results: out, expected, run, check: checkExecution, worker }),
  );
  console.log(`seed ${seed}: ${needed.length} executions, all as the seed says (${seconds()} s)`);

  const jobs = new Map();
  for (const { commit, draw } of needed) {
    const folder = folderOf(out, { seed, commit, draw });
    jobs.set(`${commit} ${draw}`, await readExecution(folder, suites));
  }
  const historiesOf = Object.entries(shapes(records)).map(([shape, entries]) => {
    const made = entries.map((entry, index) =>
      recordOf(jobs.get(`${entry.commit} ${entry.draw}`), { ...entry, seed, index }, suites),
    );
    return { shape, made, history: historyOf(made) };
  });
  if (values.sweep) {
    sweep(seed, historiesOf);
    console.log(`seed ${seed}: ${variants.length} settings measured (${seconds()} s)`);
    continue;
  }
  const lines = [];
  for (const { shape, made, history } of historiesOf) {
    for (const one of made) lines.push(JSON.stringify({ shape, ...one }));
    const { rows, first } = measure(history, points, settings);
    for (const r of rows) raw.push(rowOf(seed, shape, r));
    for (const f of first) {
      detection.push([seed, shape, f.test, f.failed, f.flaky, f.suspect].join(','));
    }
  }
  const text = `${lines.join('\n')}\n`;
  writeFileSync(join(out, 'records', `seed-${seed}.ndjson`), text);
  const hash = createHash('sha256').update(text).digest('hex');
  console.log(`seed ${seed}: records ${hash} (${seconds()} s)`);
}

if (values.sweep) {
  writeFileSync(join(out, 'settings.csv'), `${swept.join('\n')}\n`);
  writeFileSync(join(out, 'settings-detection.csv'), `${sweptFirst.join('\n')}\n`);
  console.log(`done in ${seconds()} s`);
  process.exit(0);
}
writeFileSync(join(out, 'raw.csv'), `${raw.join('\n')}\n`);
writeFileSync(join(out, 'detection.csv'), `${detection.join('\n')}\n`);
// The tables of a whole group, from the real suites, are tracked. Anything else stays with its
// raw output.
const whole = !quick && !values.exec && !values.out && seeds.length === GROUPS[group].length;
const tables = whole ? join(here, 'tables', group) : join(out, 'tables');
const metrics = join(here, 'lib', 'metrics.mjs');
const given = [metrics, join(out, 'raw.csv'), tables, JSON.stringify(settings)];
process.stdout.write(execFileSync(process.execPath, given));
console.log(`done in ${seconds()} s, at most ${limit} executions at once`);
