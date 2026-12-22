import { defineConfig } from 'vitest/config'

/**
 * The tests that run the real AI models, named `*.model.test.ts`. They need
 * the 6 GB of models, so `pnpm test:models` downloads those first, and
 * `pnpm test` leaves these tests out.
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: 'node',
    include: ['src/**/*.model.test.ts'],
    /** Each file loads models of up to a gigabyte, so only a few run at once. */
    maxWorkers: 2,
  },
})
