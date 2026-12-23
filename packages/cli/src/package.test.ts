// What `npm pack` would publish (ticket 29).
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { HELP } from './help.js';

const HERE = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('packs the bundle, the texts and the package file, and nothing else', () => {
  const out = execSync('npm pack --dry-run --json --ignore-scripts', {
    cwd: HERE,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  const [packed] = JSON.parse(out) as [{ files: { path: string }[] }];
  expect(packed.files.map((file) => file.path).sort()).toEqual([
    'LICENSE',
    'README.md',
    'dist/THIRD-PARTY-NOTICES.txt',
    'dist/flakeverdict.js',
    'package.json',
  ]);
});

test('needs nothing else to be installed', () => {
  const manifest = read('package.json');
  expect(manifest).not.toContain('workspace:');
  expect(JSON.parse(manifest)).not.toHaveProperty('dependencies');
});

test('carries the license texts of saxes and xmlchars', () => {
  const notices = read('dist/THIRD-PARTY-NOTICES.txt');
  expect(notices).toContain('saxes 6.0.0 (ISC)');
  expect(notices).toContain('Isaac Z. Schlueter');
  expect(notices).toContain('xmlchars 2.2.0 (MIT)');
  expect(notices).toContain('Permission is hereby granted');
});

test('the README shows what --help says', () => {
  expect(read('../../README.md')).toContain(`\n\`\`\`text\n${HELP}\`\`\`\n`);
});
