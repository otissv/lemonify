import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

/** Where Results are kept, named by their key. Nothing here is ever evicted. */
export interface ResultStore {
  /** Moves a finished file in under `key`; if the key is already stored the file is dropped. */
  keep(file: string, key: string): Promise<void>
  /** The sha-256 of a file, which makes a good key for a Result that has no other. */
  contentKey(file: string): Promise<string>
  has(key: string): Promise<boolean>
  open(key: string): Promise<Readable>
  /** The file, for engines that read from disk. */
  pathOf(key: string): Promise<string>
  /** Removes the file unless `isUsed`, asked before and after, and says whether it did; one that came to be used meanwhile is put back. */
  removeUnused(key: string, isUsed: () => Promise<boolean>): Promise<boolean>
  /** Every stored file with when it was last written, for the sweep of orphans. */
  list(): Promise<Array<{ key: string; modifiedMs: number }>>
}

export async function contentKey(file: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}
