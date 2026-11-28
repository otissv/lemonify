/** Why the database refused to delete a Source: a document or workflow links it. */
export const SOURCE_IN_USE_MESSAGE =
  'This image is used by a document or workflow. Remove it from there first.'

export type SourceRecord = {
  id: string
  ownerId: string
  contentHash: string
  fileName: string
  mediaType: string
  bytes: number
  width: number
  height: number
  createdAt: string
}

export interface SourceDao {
  /**
   * Stores the Source, or returns the User's existing one with the same
   * content hash, so the same image uploaded twice is one Source.
   */
  insert(
    source: SourceRecord,
  ): Promise<{ source: SourceRecord; created: boolean }>
  findById(id: string): Promise<SourceRecord | null>
  /** Newest first. */
  listByOwner(ownerId: string): Promise<SourceRecord[]>
  /** Refused with a ConflictError while a Document or Workflow uses the Source, so neither ever loses its image, even to a delete that raced its change. */
  delete(id: string): Promise<void>
  /** How many Sources, of any User, share the content hash (and so the file). */
  countByHash(contentHash: string): Promise<number>
}
