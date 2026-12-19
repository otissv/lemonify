import type { LutDimension } from '@/features/luts/lut'
import type { LutCategory } from '@/features/luts/standard-lut'

/** Why the database refused to delete a LUT: a document or workflow links it. */
export const LUT_IN_USE_MESSAGE =
  'This LUT is used by a document or workflow. Remove it from there first.'
export const MISSING_LUT_MESSAGE = 'That LUT does not exist.'

export type LutRecord = {
  id: string
  /** Null for a standard LUT, which ships with Lemonify and is everyone's. */
  ownerId: string | null
  /** A standard LUT's group; null for a User's own. */
  category: LutCategory | null
  /** The hash of the stored LUT, which names its file. */
  contentHash: string
  name: string
  dimension: LutDimension
  size: number
  bytes: number
  createdAt: string
}

/** A LUT in one User's library. */
export type UserLutRecord = LutRecord & { ownerId: string; category: null }

/** Whether the User can look a picture up in the LUT: their own, or a standard one. */
export function canUseLut(
  lut: LutRecord | null,
  userId: string,
): lut is LutRecord {
  return lut !== null && (lut.ownerId === null || lut.ownerId === userId)
}

export interface LutDao {
  /** Stores the LUT, or returns the User's existing one with the same content hash, so the same LUT added twice is one. */
  insert(lut: UserLutRecord): Promise<{ lut: LutRecord; created: boolean }>
  /** The standard LUTs, by category and name. */
  listStandard(): Promise<LutRecord[]>
  /** Up to `limit` standard LUTs of a category, by name, starting after the named one. */
  listStandardPage(
    category: LutCategory,
    after: string | undefined,
    limit: number,
  ): Promise<LutRecord[]>
  findStandardByHash(contentHash: string): Promise<LutRecord | null>
  findById(id: string): Promise<LutRecord | null>
  /** Newest first. */
  listByOwner(ownerId: string): Promise<LutRecord[]>
  /** Refused with a ConflictError while a Document or Workflow uses the LUT, even to a delete that raced its change. */
  delete(id: string): Promise<void>
  /** How many LUTs, of any User, share the content hash (and so the file). */
  countByHash(contentHash: string): Promise<number>
}
