// Builds the committed bundle of the Action, and the license texts of what it holds.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const { metafile } = await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  // Without this, paths of the package store are written into the file, and they differ between
  // systems. Names stay, because packages may rely on them.
  minify: true,
  keepNames: true,
  // Packages written for `require` ask for it by name.
  banner: {
    js: "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);",
  },
  outfile: 'dist/index.js',
  // Only upload is called of the artifact client. See stubs/.
  alias: {
    'unzip-stream': './stubs/unzip-stream.js',
    '@octokit/plugin-rest-endpoint-methods': './stubs/rest-endpoint-methods.js',
  },
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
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
  return `${name} ${version} (${license})\n\n${readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trim()}\n`;
});

writeFileSync(
  'dist/THIRD-PARTY-NOTICES.txt',
  `index.js holds the code of these packages.\n\n${[...new Set(notices)].sort().join('\n---\n\n')}`,
);
