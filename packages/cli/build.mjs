// Builds the published file, and the texts that are published with it.
// The root package.json lists @flakeverdict/core: an entry here would be published with the package.
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const { metafile } = await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  banner: { js: '#!/usr/bin/env node' },
  outfile: 'dist/flakeverdict.js',
  metafile: true,
  logLevel: 'info',
});

/** The folder of each installed package whose code is in the bundle. */
const folders = new Set(
  Object.keys(metafile.inputs).flatMap(
    (path) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(path) ?? [],
  ),
);

const notices = [...folders].map((folder) => {
  const { name, version, license } = JSON.parse(readFileSync(`${folder}/package.json`, 'utf8'));
  // licenses/ holds the upstream text of a package that ships none.
  const own = `licenses/${name.replace('/', '-')}-${version}.txt`;
  // By any case: a system whose file names differ by case would not find `license.md` as `LICENSE.md`.
  const held = new Map(readdirSync(folder).map((n) => [n.toLowerCase(), `${folder}/${n}`]));
  const names = ['license', 'license.md', 'license.txt', 'license-mit', 'licence'];
  const file = names.map((n) => held.get(n)).find(Boolean) ?? (existsSync(own) ? own : undefined);
  if (!file) throw new Error(`no license text for ${name} ${version}: add ${own}`);
  return `${name} ${version} (${license})\n\n${readFileSync(file, 'utf8').trim()}\n`;
});

writeFileSync(
  'dist/THIRD-PARTY-NOTICES.txt',
  `flakeverdict.js holds the code of these packages.\n\n${notices.sort().join('\n---\n\n')}`,
);
for (const file of ['LICENSE', 'README.md']) copyFileSync(`../../${file}`, file);
