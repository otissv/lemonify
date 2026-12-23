import type { Readable } from 'node:stream'

export type StagedUpload = {
  contentHash: string
  bytes: number
  /** Where the bytes are until they are committed; engines may read it. */
  path: string
  /** Keeps the upload under its content hash; an existing file is kept as it is. */
  commit(): Promise<void>
  /** Throws the upload away. */
  discard(): Promise<void>
}

/** Where uploaded images or LUTs are kept, named by their content hash. */
export interface SourceStore {
  stage(
    body: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<StagedUpload>
  /** The file, for engines that read from disk. */
  pathOf(contentHash: string): Promise<string>
  open(contentHash: string): Promise<Readable>
  /** Removes the file unless `isUsed`, asked before and after, and says whether it did; one that came to be used meanwhile is put back. */
  removeUnused(
    contentHash: string,
    isUsed: () => Promise<boolean>,
  ): Promise<boolean>
  /** Every stored file with when it was last written, for the sweep of orphans. */
  list(): Promise<Array<{ contentHash: string; modifiedMs: number }>>
  /** Removes uploads that were started and never finished, older than the age. */
  removeStaleUploads(olderThanMs: number, nowMs: number): Promise<void>
}
