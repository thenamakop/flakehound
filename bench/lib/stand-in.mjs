// Stands in for the three suites in the harness tests: the same outcomes, without Vitest, pytest
// or cargo. `STAND_IN_HANG="<commit> <draw>"` stops that execution after its first report.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expectedFailures } from '../check.mjs';
import { RUNNERS } from './store.mjs';
import { TESTS } from './table.mjs';

const [folder] = process.argv.slice(2);
const { BENCH_SEED, BENCH_COMMIT, BENCH_DRAW, STAND_IN_HANG } = process.env;
const failing = expectedFailures(TESTS, {
  seed: Number(BENCH_SEED),
  commit: Number(BENCH_COMMIT),
  draw: Number(BENCH_DRAW),
});

for (const runner of RUNNERS) {
  const cases = TESTS.filter((t) => t.runner === runner).map(({ name }) => {
    const written = runner === 'pytest' ? `test_${name}` : name;
    const failure = failing.has(name)
      ? '<failure message="check failed">check failed</failure>'
      : '';
    return `<testcase classname="${runner}" name="${written}">${failure}</testcase>`;
  });
  writeFileSync(
    join(folder, `${runner}.xml`),
    `<?xml version="1.0"?><testsuites><testsuite name="${runner}">${cases.join('')}</testsuite></testsuites>`,
  );
  if (STAND_IN_HANG === `${BENCH_COMMIT} ${BENCH_DRAW}`) {
    writeFileSync(join(folder, 'hanging'), '');
    // Until the harness is gone, so that nothing is left running.
    setInterval(() => {
      try {
        process.kill(process.ppid, 0);
      } catch {
        process.exit(1);
      }
    }, 100);
    await new Promise(() => {});
  }
}
