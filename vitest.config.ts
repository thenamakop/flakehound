import { defineConfig } from 'vitest/config';

// Explicit include: compiled copies of tests in dist/ must not run.
const project = (name: string) => ({
  test: { name, root: `packages/${name}`, include: ['src/**/*.test.ts'] },
});

export default defineConfig({
  test: {
    projects: [project('core'), project('cli')],
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      // Compiled copies are imported across packages and would be counted twice.
      exclude: ['**/dist/**'],
    },
  },
});
