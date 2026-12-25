// Runs the three suites once, one worker each, and puts their JUnit files in one folder.
// usage: node bench/exec.mjs <folder>
// BENCH_SEED, BENCH_COMMIT and BENCH_DRAW say which execution. Without BENCH_DRAW the draw is
// FLAKEVERDICT_RUN_INDEX, so that `flakeverdict rerun` can use this as its test command.
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { checkExecution } from './check.mjs';
import { generate } from './generate.mjs';
import { RUNNERS } from './lib/store.mjs';

const exec = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const VITEST = join(here, '..', 'node_modules', 'vitest', 'vitest.mjs');
const PYTHON = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
export const SUITES = join(here, 'results', 'suites');

/** `failed` is the exit code of a run whose tests failed, which most executions do. */
async function command(file, args, { cwd, env, failed }) {
  try {
    return (await exec(file, args, { cwd, env, maxBuffer: 64 * 1024 * 1024 })).stdout;
  } catch (error) {
    if (error.code === failed) return error.stdout;
    const tail = `${error.stdout ?? ''}${error.stderr ?? ''}`.slice(-4000);
    throw new Error(`${file} ${args.join(' ')} ended with ${error.code}\n${tail}`);
  }
}

const cargoEnv = (suites) => ({
  ...process.env,
  CARGO_TARGET_DIR: join(suites, 'nextest', 'target'),
});

/** Writes the suites and builds the Rust tests once, so that executions never wait on cargo. */
export async function prepare(suites = SUITES) {
  generate(suites);
  const options = { cwd: join(suites, 'nextest'), env: cargoEnv(suites) };
  const binaries = await command(
    'cargo',
    ['nextest', 'list', '--list-type', 'binaries-only', '--message-format', 'json'],
    options,
  );
  writeFileSync(join(options.cwd, 'binaries.json'), binaries);
  const metadata = await command('cargo', ['metadata', '--format-version', '1'], options);
  writeFileSync(join(options.cwd, 'metadata.json'), metadata);
}

/** One execution. Returns the milliseconds that each suite took. */
export async function execute(
  folder,
  { seed, commit, draw },
  { suites = SUITES, worker = 0 } = {},
) {
  mkdirSync(folder, { recursive: true });
  const report = (runner) => resolve(folder, `${runner}.xml`);
  const env = {
    ...cargoEnv(suites),
    BENCH_SEED: String(seed),
    BENCH_COMMIT: String(commit),
    BENCH_DRAW: String(draw),
    PYTHONDONTWRITEBYTECODE: '1',
    PYTEST_DISABLE_PLUGIN_AUTOLOAD: '1',
  };
  const junit = join(suites, 'nextest', 'target', 'nextest', `w${worker}`, 'junit.xml');
  const took = {};
  const timed = async (runner, run) => {
    const started = performance.now();
    await run(join(suites, runner));
    took[runner] = Math.round(performance.now() - started);
  };
  await timed('vitest', (cwd) =>
    command(
      process.execPath,
      [
        VITEST,
        'run',
        `--root=${cwd}`,
        `--config=${join(cwd, 'vitest.config.mjs')}`,
        '--reporter=junit',
        `--outputFile=${report('vitest')}`,
        '--maxWorkers=1',
      ],
      { cwd, env, failed: 1 },
    ),
  );
  await timed('pytest', (cwd) =>
    command(
      PYTHON,
      ['-m', 'pytest', '-q', '-p', 'no:cacheprovider', `--junitxml=${report('pytest')}`],
      { cwd, env, failed: 1 },
    ),
  );
  await timed('nextest', async (cwd) => {
    // A report of an earlier execution must never stand in for this one.
    rmSync(junit, { force: true });
    const args = ['nextest', 'run', '--binaries-metadata', 'binaries.json'];
    args.push('--cargo-metadata', 'metadata.json', '--profile', `w${worker}`);
    args.push('--no-fail-fast', '-j', '1');
    await command('cargo', args, { cwd, env, failed: 100 });
    copyFileSync(junit, report('nextest'));
  });
  return took;
}

if (import.meta.main) {
  const [folder] = process.argv.slice(2);
  if (!folder) throw new Error('usage: node bench/exec.mjs <folder>');
  const suites = process.env.BENCH_SUITES ?? SUITES;
  if (!existsSync(join(suites, 'nextest', 'binaries.json'))) await prepare(suites);
  const execution = {
    seed: Number(process.env.BENCH_SEED ?? 1),
    commit: Number(process.env.BENCH_COMMIT ?? 200),
    draw: Number(process.env.BENCH_DRAW ?? process.env.FLAKEVERDICT_RUN_INDEX ?? 1),
  };
  const worker = Number(process.env.BENCH_WORKER ?? 0);
  // The reports are checked before they are handed over. If one differs from the seed, the
  // caller gets none, and they stay where they were made.
  const made = mkdtempSync(join(tmpdir(), 'bench-exec-'));
  const took = await execute(made, execution, { suites, worker });
  try {
    checkExecution(made, execution);
  } catch (error) {
    throw new Error(`${error.message}\nthe reports are kept in ${made}`);
  }
  mkdirSync(folder, { recursive: true });
  for (const runner of RUNNERS) {
    copyFileSync(join(made, `${runner}.xml`), join(folder, `${runner}.xml`));
  }
  rmSync(made, { recursive: true, force: true });
  console.log(JSON.stringify(took));
}
