/**
 * Run before the end-to-end server starts (playwright.config.ts), so every run
 * begins with an empty database and bucket, as it begins with an empty data
 * folder.
 */
import { E2E_DATABASE, E2E_R2 } from '../playwright.config.ts'
import { emptyBucket } from './bucket.ts'
import { resetDatabase } from './database.ts'

await resetDatabase(E2E_DATABASE)
await emptyBucket(E2E_R2)
