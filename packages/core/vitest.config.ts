import { defineConfig } from 'vitest/config';

// For runs started in this package. Explicit include: compiled copies of tests in dist/ must not run.
export default defineConfig({
  test: {
    name: 'core',
    include: ['src/**/*.test.ts'],
    globalSetup: ['../../test/temp-folder.ts'],
    coverage: { provider: 'v8', include: ['src/**/*.ts'] },
  },
});
