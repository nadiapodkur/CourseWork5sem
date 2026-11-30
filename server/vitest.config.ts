import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    // Integration tests share one database; run files one after another.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
