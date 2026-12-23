// The analysis gets every time, id and file content from its caller (tickets 13 to 21).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const FOLDERS = ['ingest', 'analyze', 'history', 'report', 'quarantine'];
const FORBIDDEN =
  /from 'node:(?!crypto')|Date\.now|new Date\(\)|Math\.random|randomUUID|randomBytes|performance\.|process\.|fetch\(/;

const sources = FOLDERS.flatMap((folder) => {
  const url = new URL(`./${folder}/`, import.meta.url);
  // `report/` comes later in this phase.
  if (!existsSync(url)) return [];
  return readdirSync(url)
    .filter((name) => name.endsWith('.ts') && !/(\.test|^testing)\.ts$/.test(name))
    .map((name) => [`${folder}/${name}`, new URL(name, url)] as const);
});

test.each(sources)('%s reads no clock, file, network or random value', (_name, url) => {
  expect(readFileSync(url, 'utf8')).not.toMatch(FORBIDDEN);
});
