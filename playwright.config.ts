import { defineConfig, devices } from '@playwright/test'

import { CHROMIUM_WEBGPU_ARGS } from './src/features/render-engine/testing/browser-launch.ts'
import {
  ENV_FILE_VARIABLE,
  readEnvironment,
} from './src/server/config/environment.ts'
import { r2Environment } from './src/server/storage/r2-config.ts'
import { e2eBucket } from './src/server/testing/e2e-bucket.ts'

/** The run has settings of its own, and never reads development's. The server, the setup and the command line it starts are handed this on. */
const ENV_FILE = '.env.e2e'
process.env[ENV_FILE_VARIABLE] = ENV_FILE

const PORT = 3200
/** What the test that reads the metrics sends. */
export const E2E_METRICS_TOKEN = 'e2e-metrics-e2e-metrics-e2e-metrics'
const REALTIME_PORT = 3201
const ORIGIN = `http://localhost:${PORT}`

export const E2E_ORIGIN = ORIGIN
export const E2E_REALTIME_URL = `ws://localhost:${REALTIME_PORT}/realtime`
export const E2E_DATA_DIR = 'e2e/.data'
/** The run's own database on the Postgres server in .env.e2e; it is emptied when the server starts. */
export const E2E_DATABASE = 'lemonify_e2e'
/** The bucket in .env.e2e, which the run keeps its files in; it is emptied when the server starts. */
export const E2E_R2 = e2eBucket(readEnvironment())
const RESPONSIVENESS_SPEC = /responsiveness\.spec\.ts/
/** The specs of the browser engines, which Firefox runs on WebGL 2 too (decision 15): the engine picked, and the parity of what it draws (decision 19). */
const ENGINE_SPECS = /(render-engine|engine-snapshots)\.spec\.ts/
const RESET = `node --disable-warning=ExperimentalWarning --experimental-transform-types --import ./scripts/images/register-alias.ts e2e/reset.ts`

/**
 * End-to-end tests run against the production build, served by a server of
 * their own with an empty data directory, database and bucket, so they check the app
 * as it ships and never touch the data of the person running them.
 * Global setup signs an account up and fills the server with one document per
 * test case; the specs then open those documents and compare what the editor
 * shows with the snapshots in `e2e/snapshots`.
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.run/results',
  snapshotPathTemplate: '{testDir}/snapshots/{arg}{ext}',
  fullyParallel: true,
  workers: 4,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  globalSetup: './e2e/global-setup.ts',
  expect: {
    toHaveScreenshot: { animations: 'disabled', maxDiffPixelRatio: 0.002 },
  },
  use: {
    baseURL: ORIGIN,
    storageState: 'e2e/.run/auth.json',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    trace: 'retain-on-failure',
  },
  projects: [
    /** Chromium with WebGPU switched on, on the SwiftShader adapter, so it runs both engines (decision 15). */
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { args: [...CHROMIUM_WEBGPU_ARGS] },
      },
      testIgnore: RESPONSIVENESS_SPEC,
    },
    /** Firefox runs the engine specs on WebGL 2, which is what Firefox on Linux gets (decision 15). */
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
      testMatch: ENGINE_SPECS,
    },
    /**
     * Times the server's answers, so it runs after every other spec, when no
     * other spec's renders share the server (e2e/responsiveness.spec.ts).
     */
    {
      name: 'responsiveness',
      use: { ...devices['Desktop Chrome'] },
      testMatch: RESPONSIVENESS_SPEC,
      dependencies: ['chromium'],
    },
  ],
  webServer: {
    command: `sh -c "rm -rf ${E2E_DATA_DIR} && ${RESET} && pnpm build && exec pnpm exec vite preview --port ${PORT} --strictPort"`,
    url: `${ORIGIN}/sign-in`,
    /** Building takes about half a minute before the server starts. */
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      LEMONIFY_DATA_DIR: E2E_DATA_DIR,
      POSTGRES_DATABASE: E2E_DATABASE,
      VALKEY_PREFIX: 'lemonify-e2e',
      [ENV_FILE_VARIABLE]: ENV_FILE,
      /** Named here too, so nothing else can point the server, whose cleanup deletes files, at another bucket. */
      ...r2Environment(E2E_R2),
      LEMONIFY_BASE_URL: ORIGIN,
      LEMONIFY_REALTIME_PORT: String(REALTIME_PORT),
      LEMONIFY_RATE_LIMIT_MULTIPLIER: '100',
      LEMONIFY_METRICS_TOKEN: E2E_METRICS_TOKEN,
      LEMONIFY_AUTH_SECRET: 'e2e-secret-e2e-secret-e2e-secret-0123456789',
    },
  },
})
