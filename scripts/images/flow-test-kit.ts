import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import sharp from 'sharp'
import { afterEach, beforeEach, vi } from 'vitest'

import { databaseEnvironment } from '../../src/server/config/config.ts'
import { r2Environment } from '../../src/server/storage/r2-config.ts'
import { createTestBucket } from '../../src/server/testing/test-bucket.ts'
import { createTestDatabase } from '../../src/server/testing/test-database.ts'
import { COMMANDS } from './commands/index.ts'
import { dispatch } from './dispatch.ts'
import { outputOf } from './testing/command-output.ts'

const run = promisify(execFile)
const ROOT = path.resolve(import.meta.dirname, '../..')
/** How long one command started as its own process may take. */
export const PROCESS_TIMEOUT = 60_000
/**
 * One flow test runs a dozen commands against a real database and renders
 * real images, so on a busy machine it takes seconds, not the default 5 s.
 */
const FLOW_TEST_TIMEOUT = 30_000

/** The folders a command-line flow test works in: a data folder of its own, and one for the files it writes. */
export const flow = { dataDir: '', workDir: '' }

/** Points the command line at a database and a bucket of the test's own; the answer drops both. */
export async function stubTestStorage(): Promise<() => Promise<void>> {
  const test = await createTestDatabase()
  await test.database.destroy()
  const bucket = createTestBucket()
  const settings = {
    ...databaseEnvironment(test.config),
    ...r2Environment(bucket.config),
  }
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value)
  return async () => {
    await bucket.close()
    await test.close()
  }
}

/** Gives each test of the file empty folders and an empty database, and points the command line at them. */
export function setUpFlowFolders(): void {
  vi.setConfig({ testTimeout: FLOW_TEST_TIMEOUT })
  let dropStorage: (() => Promise<void>) | undefined
  beforeEach(async () => {
    flow.dataDir = mkdtempSync(path.join(os.tmpdir(), 'lemonify-flow-data-'))
    flow.workDir = mkdtempSync(path.join(os.tmpdir(), 'lemonify-flow-work-'))
    vi.stubEnv('LEMONIFY_DATA_DIR', flow.dataDir)
    dropStorage = await stubTestStorage()
  })
  afterEach(async () => {
    await dropStorage?.()
    dropStorage = undefined
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    rmSync(flow.dataDir, { recursive: true, force: true })
    rmSync(flow.workDir, { recursive: true, force: true })
  })
}

/** Runs one command as a person would, with --json, and gives back its result. */
export async function cli<T = Record<string, unknown>>(
  ...argv: string[]
): Promise<T> {
  const selected = dispatch(COMMANDS, [...argv, '--json'])
  if (selected.kind !== 'run') throw new Error('expected a command')
  const printed = await outputOf(() =>
    selected.command.execute(selected.argv, { json: true, progress: false }),
  )
  const parsed: { result: T } = JSON.parse(printed)
  return parsed.result
}

/** Writes a small PNG of one colour in the work folder and returns its path. */
export async function makeImage(
  name: string,
  size: { width: number; height: number } = { width: 64, height: 48 },
  colour = '#d33',
): Promise<string> {
  const file = path.join(flow.workDir, name)
  await sharp({ create: { ...size, channels: 3, background: colour } })
    .png()
    .toFile(file)
  return file
}

/** Runs `pnpm images` as its own process with --json, as a person or an agent would, and gives back its result. */
export async function images<T = Record<string, unknown>>(
  ...args: string[]
): Promise<T> {
  const { stdout } = await run(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      '--experimental-transform-types',
      '--import',
      path.join(ROOT, 'scripts/images/register-alias.ts'),
      path.join(ROOT, 'scripts/images/index.ts'),
      ...args,
      '--json',
    ],
    { cwd: ROOT, env: process.env, timeout: PROCESS_TIMEOUT },
  )
  const parsed: { result: T } = JSON.parse(stdout)
  return parsed.result
}
