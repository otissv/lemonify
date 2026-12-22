/** Small facts kept with an object, as text. */
export type ObjectMetadata = Readonly<Record<string, string>>

export type StoredObject = { key: string; modifiedMs: number }

export type FetchedObject = { metadata: ObjectMetadata; modifiedMs: number }

/**
 * Files kept in the cloud, each under a key such as `sources/<hash>`. A file
 * is found as soon as `put` ends, on every server. Every method throws
 * `UnavailableError` when the storage cannot be reached.
 */
export interface ObjectStorage {
  put(key: string, file: string, metadata?: ObjectMetadata): Promise<void>
  /** Writes the object to `file`; undefined, and no file, when there is none. */
  fetch(key: string, file: string): Promise<FetchedObject | undefined>
  has(key: string): Promise<boolean>
  /** Does nothing when there is none. */
  remove(key: string): Promise<void>
  /** Every object whose key starts with `prefix`. */
  list(prefix: string): AsyncIterable<StoredObject>
}
