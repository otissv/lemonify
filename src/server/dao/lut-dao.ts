import type { LutDimension } from '@/features/luts/lut'

/** Why the database refused to delete a LUT: a document or workflow links it. */
export const LUT_IN_USE_MESSAGE =
  'This LUT is used by a document or workflow. Remove it from there first.'
export const MISSING_LUT_MESSAGE = 'That LUT does not exist.'

export type LutRecord = {
  id: string
  ownerId: string
  /** The hash of the stored LUT, which names its file. */
  contentHash: string
  name: string
  dimension: LutDimension
  size: number
  bytes: number
  createdAt: string
}

export interface LutDao {
  /** Stores the LUT, or returns the User's existing one with the same content hash, so the same LUT added twice is one. */
  insert(lut: LutRecord): Promise<{ lut: LutRecord; created: boolean }>
  findById(id: string): Promise<LutRecord | null>
  /** Newest first. */
  listByOwner(ownerId: string): Promise<LutRecord[]>
  /** Refused with a ConflictError while a Document or Workflow uses the LUT, even to a delete that raced its change. */
  delete(id: string): Promise<void>
  /** How many LUTs, of any User, share the content hash (and so the file). */
  countByHash(contentHash: string): Promise<number>
}
