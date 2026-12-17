// Live model eval — needs MOONSHOT_API_KEY, never runs in CI. Use `npm run ai:golden`.
import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: 'node',
    include: ['tests/ai-golden/**/*.test.ts'],
    testTimeout: 120_000,
    fileParallelism: false,
  },
});
