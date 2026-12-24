// Makes `page.generated.ts` from `page.ts`: the text of the script in the HTML report. Both bundles
// hold it as a string, so no bundler can change the code. Run: pnpm generate:page
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../src/report/${path}`, import.meta.url));

export const GENERATED = at('page.generated.ts');

export function generate() {
  const source = readFileSync(at('page.ts'), 'utf8').replaceAll('\r\n', '\n');
  const script = stripTypeScriptTypes(source).replace(/^export /gm, '');
  return `// Made from page.ts by \`pnpm generate:page\`. Do not edit.
export const PAGE_SCRIPT = ${JSON.stringify(`${script}page();\n`)};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(GENERATED, generate());
