import type { R2Config } from '../src/server/storage/r2-config.ts'
import {
  BUCKET_FOLDERS,
  BUCKET_MARKER,
} from '../src/server/storage/bucket-owner.ts'
import { R2ObjectStorage } from '../src/server/storage/r2-object-storage.ts'

const REMOVED_AT_ONCE = 25

/** Removes the files an earlier run left in the bucket, and then its mark, since each run has a new database. Anything else is left alone. */
export async function emptyBucket(config: R2Config): Promise<void> {
  const bucket = new R2ObjectStorage(config)
  try {
    let batch: Array<Promise<void>> = []
    for (const folder of BUCKET_FOLDERS) {
      for await (const { key } of bucket.list(folder)) {
        batch.push(bucket.remove(key))
        if (batch.length < REMOVED_AT_ONCE) continue
        await Promise.all(batch)
        batch = []
      }
    }
    await Promise.all(batch)
    await bucket.remove(BUCKET_MARKER)
  } finally {
    bucket.close()
  }
}
