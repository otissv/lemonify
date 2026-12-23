import { z } from 'zod'

import { ValidationError } from '../errors.ts'
import type { R2Config } from './r2-config.ts'
import { R2ObjectStorage } from './r2-object-storage.ts'

/** The object that says which database a bucket belongs to. */
export const BUCKET_MARKER = 'lemonify-database.json'
/** The folders the app keeps its files in. */
export const BUCKET_FOLDERS = [
  'sources/',
  'results/',
  'luts/',
  'renders/',
] as const

/** The name as well as the id, since a copy of a database has the id of the one it was copied from. */
export const databaseIdentitySchema = z.object({
  id: z.uuid(),
  name: z.string().min(1),
})
export type DatabaseIdentity = z.infer<typeof databaseIdentitySchema>

function parseMark(text: string): DatabaseIdentity | undefined {
  try {
    return databaseIdentitySchema.parse(JSON.parse(text))
  } catch {
    return undefined
  }
}

async function hasFiles(bucket: R2ObjectStorage): Promise<boolean> {
  for (const folder of BUCKET_FOLDERS) {
    for await (const _file of bucket.list(folder)) return true
  }
  return false
}

function howToClaim(bucket: string): string {
  return `Check the R2_ and POSTGRES_ settings. Only if this database should have the bucket, run "pnpm bucket:claim ${bucket}".`
}

function requireOwner(
  text: string | undefined,
  database: DatabaseIdentity,
  bucket: string,
): void {
  const owner = text === undefined ? undefined : parseMark(text)
  if (owner === undefined) {
    throw new ValidationError(
      `The mark in the bucket ${bucket} that says which database it belongs to cannot be read. ${howToClaim(bucket)}`,
    )
  }
  if (owner.id === database.id && owner.name === database.name) return
  const whose =
    owner.name === database.name
      ? `another database named ${owner.name}`
      : `the database ${owner.name}, not to ${database.name}`
  throw new ValidationError(
    `The bucket ${bucket} belongs to ${whose}. ${howToClaim(bucket)}`,
  )
}

async function withBucket<T>(
  config: R2Config,
  work: (bucket: R2ObjectStorage) => Promise<T>,
): Promise<T> {
  const bucket = new R2ObjectStorage(config)
  try {
    return await work(bucket)
  } finally {
    bucket.close()
  }
}

/**
 * Stops the app as it starts when its bucket cannot be used or belongs to
 * another database, whose files the cleanup would delete (decision 29, "Tie
 * each bucket to its database?"). An empty bucket is marked as this database's.
 */
export function checkBucketOwner(
  config: R2Config,
  database: DatabaseIdentity,
): Promise<void> {
  return withBucket(config, async (bucket) => {
    const mark = await bucket.readText(BUCKET_MARKER)
    if (mark !== undefined) {
      requireOwner(mark, database, config.bucket)
      return
    }
    if (await hasFiles(bucket)) {
      // Another server of this database may have marked it and stored a file since.
      const marked = await bucket.readText(BUCKET_MARKER)
      if (marked === undefined) {
        throw new ValidationError(
          `The bucket ${config.bucket} has files but does not say which database they belong to. ${howToClaim(config.bucket)}`,
        )
      }
      requireOwner(marked, database, config.bucket)
      return
    }
    const text = JSON.stringify(database)
    if (await bucket.createText(BUCKET_MARKER, text)) return
    requireOwner(await bucket.readText(BUCKET_MARKER), database, config.bucket)
  })
}

/**
 * Gives the bucket to this database, whoever had it. The person names the
 * bucket, so a wrong setting cannot take one by mistake. Returns whose it was,
 * when it said.
 */
export async function claimBucket(
  config: R2Config,
  database: DatabaseIdentity,
  named: string | undefined,
): Promise<DatabaseIdentity | undefined> {
  if (named !== config.bucket) {
    throw new ValidationError(
      `Name the bucket in the settings to give it to the database ${database.name}: pnpm bucket:claim ${config.bucket}`,
    )
  }
  return withBucket(config, async (bucket) => {
    const mark = await bucket.readText(BUCKET_MARKER)
    await bucket.writeText(BUCKET_MARKER, JSON.stringify(database))
    return mark === undefined ? undefined : parseMark(mark)
  })
}
