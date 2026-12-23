import type { MatchedBy } from '@/features/sources/search-match'
import type { ImageSort } from '@/features/sources/image-requests'

import type { PageRequest } from '../lists/page.ts'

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

/** A Source of a list, with the value the list is sorted on. */
export type SourceListItem = { source: SourceRecord; key: string | number }

export type WordMatch = {
  id: string
  by: Exclude<MatchedBy, MatchedBy.Meaning>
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
  /** Those of the content hashes the owner has an image of. */
  heldHashes(
    ownerId: string,
    hashes: ReadonlyArray<string>,
  ): Promise<Set<string>>
  /** Those of the owner's among the ids, in no order. */
  findMany(ownerId: string, ids: ReadonlyArray<string>): Promise<SourceRecord[]>
  countByOwner(ownerId: string): Promise<number>
  /**
   * Every Source of the owner whose file name holds all the words, then those
   * whose caption does, then those whose read text does, each once and each
   * group in the order of `sort`. No words match every name.
   */
  matching(
    ownerId: string,
    words: ReadonlyArray<string>,
    sort: ImageSort,
  ): Promise<WordMatch[]>
  /** The asked-for page of them. Numbers in names count as numbers, so picture 2 comes before picture 10. */
  listPage(
    ownerId: string,
    sort: ImageSort,
    request: PageRequest,
  ): Promise<SourceListItem[]>
  /** Refused with a ConflictError while a Document or Workflow uses the Source, so neither ever loses its image, even to a delete that raced its change. */
  delete(id: string): Promise<void>
  /** Deletes those of the owner's that no Document or Workflow uses, and gives their ids. */
  deleteUnused(ownerId: string, ids: ReadonlyArray<string>): Promise<string[]>
  /** How many Sources, of any User, share the content hash (and so the file). */
  countByHash(contentHash: string): Promise<number>
}
