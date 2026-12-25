// Did every execution do what its seed says? A slow machine must not add flakiness of its own.
// Neither the records nor the detector use this file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXED_AT, LATE_SHARE, OUTAGE_COMMITS, REGRESSION, TESTS } from './lib/table.mjs';

export class CheckError extends Error {
  name = 'CheckError';
}

// Its own copy of the hash that the suites use: FNV-1a with a final mix.
function hash(text) {
  let h = 0x811c9dc5;
  for (const byte of Buffer.from(text)) h = Math.imul(h ^ byte, 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The names of the tests that must fail in this execution. */
export function expectedFailures(tests, { seed, commit, draw }) {
  const drawn = (name) => hash(`${seed}:${name}:${commit}:${draw}`) / 2 ** 32;
  const place = (name) => hash(`order:${seed}:${commit}:${draw}:${name}`);
  const before = (a, b) => place(a) < place(b) || (place(a) === place(b) && a < b);
  const helper = (kind, group) => tests.find((t) => t.kind === kind && t.group === group).name;
  const fails = {
    stable: () => false,
    setter: () => false,
    resetter: () => false,
    random: ({ name, p }) => drawn(name) < p,
    timing: ({ name }) => drawn(name) < LATE_SHARE,
    broken: () => true,
    fixed: () => commit < FIXED_AT,
    regression: () => commit >= REGRESSION[0] && commit <= REGRESSION[1],
    outage: () => draw === 1 && OUTAGE_COMMITS.includes(commit),
    // The setter ran before it, and no reset came between.
    victim: ({ name, group }) => {
      const setter = helper('setter', group);
      const resetter = helper('resetter', group);
      return before(setter, name) && !(before(setter, resetter) && before(resetter, name));
    },
  };
  return new Set(tests.filter((t) => fails[t.kind](t)).map((t) => t.name));
}

const CASE = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;

/** Read without the project's reader, which is part of what is measured. */
function outcomes(xml, file) {
  const found = new Map();
  for (const [, attributes, body = ''] of xml.matchAll(CASE)) {
    const name = /\bname="([^"]*)"/.exec(attributes)?.[1].replace(/^test_/, '');
    if (found.has(name)) throw new CheckError(`${name} (${file}): reported twice`);
    const ran = /<(failure|error)\b/.test(body) ? 'failed' : 'passed';
    found.set(name, /<skipped\b/.test(body) ? 'skipped' : ran);
  }
  return found;
}

/** Throws at the first test whose report differs from what the seed says. */
export function checkExecution(dir, execution, tests = TESTS) {
  const failing = expectedFailures(tests, execution);
  const { seed, commit, draw } = execution;
  const where = `seed ${seed}, commit ${commit}, draw ${draw}`;
  for (const runner of ['vitest', 'pytest', 'nextest']) {
    const file = `${runner}.xml`;
    const found = outcomes(readFileSync(join(dir, file), 'utf8'), file);
    for (const { name } of tests.filter((t) => t.runner === runner)) {
      const wanted = failing.has(name) ? 'failed' : 'passed';
      const got = found.get(name) ?? 'missing';
      found.delete(name);
      if (got !== wanted) {
        throw new CheckError(
          `${name} (${file}): ${wanted} expected, the report says ${got} (${where})`,
        );
      }
    }
    const [extra] = found.keys();
    if (extra !== undefined) throw new CheckError(`${extra} (${file}): not a test of this suite`);
  }
}
