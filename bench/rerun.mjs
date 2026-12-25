// `flakeverdict rerun` on the suites at commit 200, one call for each settings seed, to see how
// many runs it takes to decide. No `--test`, so nothing here reads a label.
// usage: node bench/rerun.mjs [--max-runs <n>]   (after `pnpm build`)
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { prepare } from './exec.mjs';
import { SETTINGS_SEEDS } from './lib/schedule.mjs';
import { RUNNERS } from './lib/store.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const { values } = parseArgs({ options: { 'max-runs': { type: 'string' } } });

// Built once, so that the calls don't build at the same time.
const suites = join(here, 'results', 'settings', 'suites');
await prepare(suites);
// Each attempt has its own folder: with a history that is there, `rerun` could select only the
// suspects and change the budgets.
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const folder = join(here, 'results', 'settings', 'rerun', stamp);
mkdirSync(folder, { recursive: true });

function call(seed, worker) {
  const out = join(folder, `seed-${seed}.json`);
  const args = [join(root, 'packages', 'cli', 'dist', 'flakeverdict.js'), 'rerun'];
  args.push('--cmd', 'node bench/exec.mjs "{runDir}"');
  for (const runner of RUNNERS) args.push('--junit', `{runDir}/${runner}.xml`);
  // The default of 30 minutes could end a call before its 149 runs.
  args.push('--max-time', '3h', '--format', 'json', '--out', out, '--quiet');
  args.push('--history', join(folder, `seed-${seed}.history.jsonl`));
  if (values['max-runs']) args.push('--max-runs', values['max-runs']);
  // The draw of each run is its number in the call.
  const { BENCH_DRAW: _, ...inherited } = process.env;
  const env = {
    ...inherited,
    BENCH_SEED: String(seed),
    BENCH_COMMIT: '200',
    BENCH_WORKER: String(worker),
    BENCH_SUITES: suites,
  };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
    child.on('close', (code) => {
      // 4: a test is still undecided.
      if (code !== 0 && code !== 4) return reject(new Error(`seed ${seed}: rerun exit ${code}`));
      const { runs, stopped } = JSON.parse(readFileSync(out, 'utf8'));
      console.log(`seed ${seed}: rerun exit ${code}, ${runs} runs, stopped "${stopped}"`);
      resolve();
    });
  });
}

await Promise.all(SETTINGS_SEEDS.map(call));
console.log(`results in ${folder}`);
