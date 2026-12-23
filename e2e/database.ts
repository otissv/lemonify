import path from 'node:path'

import { E2E_DATA_DIR, E2E_DATABASE, E2E_R2 } from '../playwright.config.ts'
import { loadDatabaseConfig } from '../src/server/config/config.ts'
import type { DatabaseConfig } from '../src/server/config/config.ts'
import { readEnvironment } from '../src/server/config/environment.ts'
import { createDatabase, dropDatabase } from '../src/server/database/admin.ts'
import type { R2Config } from '../src/server/storage/r2-config.ts'

/** The data a command line process works on: a data folder, a database and the bucket that belongs to it, all of the run's own. */
export type CliStore = { dataDir: string; database: string; bucket: R2Config }

/** What the end-to-end server and its global setup work on. */
export const E2E_STORE: CliStore = {
  dataDir: path.resolve(E2E_DATA_DIR),
  database: E2E_DATABASE,
  bucket: E2E_R2,
}

/** The Postgres server in the POSTGRES_ settings, with the database named `name`. */
export function storeDatabase(name: string): DatabaseConfig {
  return { ...loadDatabaseConfig(readEnvironment()), database: name }
}

/** Drops the database if a run left it, and creates it empty; the app migrates it when it starts. */
export async function resetDatabase(name: string): Promise<void> {
  const server = storeDatabase(name)
  await dropDatabase(server, name)
  await createDatabase(server, name)
}

export async function removeDatabase(name: string): Promise<void> {
  await dropDatabase(storeDatabase(name), name)
}
