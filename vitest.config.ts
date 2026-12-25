import { defineConfig } from 'vitest/config';

// Explicit include: compiled copies of tests in dist/ must not run.
const project = (
  name: string,
  root = `packages/${name}`,
  more: { globalSetup?: string[]; testTimeout?: number } = {},
) => ({
  test: { name, root, include: ['src/**/*.test.ts'], ...more },
});

export default defineConfig({
  test: {
    // Once for the whole run: projects do not inherit it.
    globalSetup: ['test/temp-folder.ts'],
    projects: [
      project('core'),
      project('action', 'action'),
      // These start processes, many of them for `rerun`.
      project('cli', undefined, { globalSetup: ['test/build.ts'], testTimeout: 60_000 }),
      // The benchmark's own code. Its suites are not tests of this project and never run here.
      {
        test: {
          name: 'bench',
          root: 'bench',
          include: ['lib/**/*.test.mjs'],
          globalSetup: ['../packages/cli/test/build.ts'],
          testTimeout: 60_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts', 'action/src/**/*.ts'],
    },
  },
});
