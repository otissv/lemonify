import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'
import type { TestProjectInlineConfiguration } from 'vitest/config'
import { playwright } from '@vitest/browser-playwright'
import viteReact from '@vitejs/plugin-react'

import { ENV_FILE_VARIABLE } from './src/server/config/environment.ts'
import { CHROMIUM_WEBGPU_ARGS } from './src/features/render-engine/testing/browser-launch.ts'
import {
  sharpFill,
  sharpLayer,
  sharpPicture,
  sharpRender,
} from './src/features/render-engine/testing/sharp-commands.ts'

/** The tests have settings of their own, and never read development's. Set here for the global setup, and handed on to every test and process it starts. */
process.env[ENV_FILE_VARIABLE] = '.env.test'

/**
 * Tests that start processes of their own (workers, CLI commands, a web
 * server's pool) are named `*.process.test.ts`. They run after the rest, so
 * the processes they start do not take the CPU from tests with short timeouts.
 */
const PROCESS_TESTS = [
  'src/**/*.process.test.ts',
  'scripts/**/*.process.test.ts',
]

/** Tests that run the real AI models; they have a config of their own, `vitest.models.config.ts`. */
const MODEL_TESTS = ['src/**/*.model.test.ts']

/** Gives the processes a test starts the stand-in models the test itself has. */
const CHILD_PROCESS_SETUP = `--disable-warning=ExperimentalWarning --import=${path.resolve('scripts/testing/child-process-setup.ts')}`

/**
 * Tests of the browser engines are named `*.browser.test.ts` and run in real
 * browsers, in Vitest browser mode (decision 18 of the browser preview
 * to-do): Chromium with WebGPU switched on, which gives the SwiftShader
 * adapter, runs both engines, and Firefox runs WebGL 2 (decision 15). They
 * need no database. They run last, on their own: the Chromium ones draw on the
 * CPU, and beside the unit tests both run out of time.
 */
const BROWSER_TESTS = ['src/**/*.browser.test.ts']

/**
 * Tests that use Postgres copy the run's template database, many inside the
 * test itself. Every test file starts at once, and Postgres copies from one
 * template one at a time, so a copy at the start of a run can wait longer
 * than Vitest's default of 5 seconds.
 */
const DATABASE_TEST_TIMEOUT_MS = 20_000

/** The unit and process tests, in jsdom, each with a database of its own. */
const JSDOM_PROJECT = {
  resolve: { tsconfigPaths: true },
  plugins: [viteReact()],
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
    globalSetup: [
      './src/test/global-setup.ts',
      './src/test/object-storage-setup.ts',
    ],
    testTimeout: DATABASE_TEST_TIMEOUT_MS,
    hookTimeout: DATABASE_TEST_TIMEOUT_MS,
    /** No test may use the database in .env.test; each makes its own (src/server/testing/test-database.ts). */
    env: {
      POSTGRES_DATABASE: 'lemonify_test_none',
      NODE_OPTIONS: CHILD_PROCESS_SETUP,
      /** Nor any real bucket; each makes its own on a stand-in (src/server/testing/test-bucket.ts). Nothing listens here. */
      R2_ENDPOINT: 'http://127.0.0.1:1',
      R2_ACCESS_KEY_ID: 'none',
      R2_SECRET_ACCESS_KEY: 'none',
      R2_BUCKET: 'lemonify-test-none',
    },
  },
} satisfies TestProjectInlineConfiguration

function browserProject(
  name: string,
  browser: 'chromium' | 'firefox',
  args: ReadonlyArray<string>,
): TestProjectInlineConfiguration {
  return {
    resolve: { tsconfigPaths: true },
    test: {
      name,
      include: BROWSER_TESTS,
      sequence: { groupOrder: 2 },
      testTimeout: 30_000,
      browser: {
        enabled: true,
        headless: true,
        provider: playwright({ launchOptions: { args: [...args] } }),
        instances: [{ browser }],
        commands: { sharpPicture, sharpFill, sharpLayer, sharpRender },
      },
    },
  }
}

export default defineConfig({
  test: {
    projects: [
      {
        ...JSDOM_PROJECT,
        test: {
          ...JSDOM_PROJECT.test,
          name: 'unit',
          include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
          exclude: [
            ...configDefaults.exclude,
            ...PROCESS_TESTS,
            ...MODEL_TESTS,
            ...BROWSER_TESTS,
          ],
          sequence: { groupOrder: 0 },
        },
      },
      {
        ...JSDOM_PROJECT,
        test: {
          ...JSDOM_PROJECT.test,
          name: 'processes',
          include: PROCESS_TESTS,
          sequence: { groupOrder: 1 },
        },
      },
      browserProject('browser-chromium', 'chromium', CHROMIUM_WEBGPU_ARGS),
      browserProject('browser-firefox', 'firefox', []),
    ],
  },
})
