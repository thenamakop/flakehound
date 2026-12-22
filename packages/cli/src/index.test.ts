import { execFileSync, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, expect, test } from 'vitest';
import pkg from '../package.json' with { type: 'json' };

const root = fileURLToPath(new URL('..', import.meta.url));

beforeAll(() => {
  execSync('pnpm run build', { cwd: root, stdio: 'pipe' });
}, 60_000);

test('built bundle prints the package version', () => {
  const out = execFileSync(process.execPath, ['dist/flakehound.js', '--version'], { cwd: root });
  expect(out.toString().trim()).toBe(pkg.version);
});
