import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 20000,
    hookTimeout: 20000,
    fileParallelism: false,
    env: {
      EXPOSE_DEBUG_TOKENS: 'true',
    },
  },
});
