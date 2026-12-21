import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: { __TARGET__: JSON.stringify('chrome'), __TEST__: 'true' },
  test: { include: ['test/**/*.test.ts'], environment: 'node' },
});
