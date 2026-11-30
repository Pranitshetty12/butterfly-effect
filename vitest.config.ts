import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    maxWorkers: 2,
    projects: [
      { test: { name: 'unit', include: ['packages/*/test/**/*.test.{ts,tsx}'], exclude: ['**/*.container.test.ts', '**/node_modules/**'], testTimeout: 30_000 } },
      {
        test: {
          name: 'container',
          include: ['packages/*/test/**/*.container.test.ts'],
          exclude: ['**/node_modules/**'],
          fileParallelism: false,
          testTimeout: 300_000,
          hookTimeout: 600_000,
        },
      },
    ],
  },
});
