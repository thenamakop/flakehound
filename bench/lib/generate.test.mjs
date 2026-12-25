import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, test } from 'vitest';
import { generate, labels } from '../generate.mjs';

const out = mkdtempSync(join(tmpdir(), 'fv-generate-'));
afterAll(() => rmSync(out, { recursive: true, force: true }));

test('the tracked labels are the generator table, with the counts of the design', () => {
  const tracked = readFileSync(fileURLToPath(new URL('../labels.json', import.meta.url)), 'utf8');
  expect(JSON.parse(tracked)).toEqual(labels());
  const counts = {};
  for (const label of Object.values(labels())) counts[label] = (counts[label] ?? 0) + 1;
  expect(counts).toEqual({
    stable: 200,
    'random-1': 30,
    'random-5': 30,
    'random-20': 30,
    order: 10,
    timing: 10,
    broken: 10,
    fixed: 10,
    regression: 10,
    outage: 80,
  });
});

test('every test is in one suite, under a name that says nothing', () => {
  generate(out);
  const read = (path) => readFileSync(join(out, path), 'utf8');
  const names = [
    ...[...read('pytest/test_suite.py').matchAll(/^def test_(\w+)\(/gm)].map((m) => m[1]),
    ...[...read('nextest/src/lib.rs').matchAll(/^#\[test\]\nfn (\w+)\(/gm)].map((m) => m[1]),
    ...Object.keys(JSON.parse(/^const SPECS = (.*);$/m.exec(read('vitest/suite.test.mjs'))[1])),
  ];
  expect(names.sort()).toEqual(Object.keys(labels()).sort());
  expect(names.every((name) => /^t\d{3}$/.test(name))).toBe(true);
  const files = readdirSync(out, { recursive: true }).join(' ');
  expect(files).not.toMatch(/stable|random|order|timing|broken|fixed|regression|outage|flak/i);
});
