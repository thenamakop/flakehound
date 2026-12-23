import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** The end-to-end tests run the built bundle, so it is built once before all of them. */
export function setup(): void {
  execSync('pnpm build', {
    cwd: fileURLToPath(new URL('../../..', import.meta.url)),
    stdio: 'pipe',
  });
}
