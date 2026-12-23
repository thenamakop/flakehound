import { defineConfig } from 'vitest/config';

// Explicit include: compiled copies of tests in dist/ must not run.
const project = (name: string, more: { globalSetup?: string[]; testTimeout?: number } = {}) => ({
  test: { name, root: `packages/${name}`, include: ['src/**/*.test.ts'], ...more },
});

export default defineConfig({
  test: {
    // Once for the whole run: projects do not inherit it.
    globalSetup: ['test/temp-folder.ts'],
    projects: [
      project('core'),
      // These start processes, many of them for `rerun`.
      project('cli', { globalSetup: ['test/build.ts'], testTimeout: 60_000 }),
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
    },
  },
});
