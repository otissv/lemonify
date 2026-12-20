import type { LutDimension } from '@/features/luts/lut'

/** Why the database refused to delete a LUT: a document or workflow links it. */
export const LUT_IN_USE_MESSAGE =
  'This LUT is used by a document or workflow. Remove it from there first.'
export const MISSING_LUT_MESSAGE = 'That LUT does not exist.'

export type LutRecord = {
  id: string
  /** Null for a standard LUT, which ships with Lemonify and is everyone's. */
  ownerId: string | null
  /** A standard LUT's group and the group within it; null for a User's own. */
  category: string | null
  subcategory: string | null
  /** What a standard LUT does to colour. */
  description: string | null
  /** The hash of the stored LUT, which names its file. */
  contentHash: string
  name: string
  dimension: LutDimension
  size: number
  bytes: number
  createdAt: string
}

/** A LUT in one User's library. */
export type UserLutRecord = LutRecord & {
  ownerId: string
  category: null
  subcategory: null
  description: null
}

/** A LUT that ships with Lemonify, as the catalogue lists it. */
export type StandardLutRecord = LutRecord & {
  ownerId: null
  category: string
  subcategory: string
  description: string
}

/** Which standard LUTs a list holds: a category, or one group within it. */
export type LutShelf = { category: string; subcategory?: string }

const SHELVED = [
  'name',
  'category',
  'subcategory',
  'description',
  'contentHash',
  'dimension',
  'size',
  'bytes',
] as const

/** What must be written and removed for the kept standard LUTs to match the wanted ones. */
export function planStandardSync(
  kept: ReadonlyArray<LutRecord>,
  wanted: ReadonlyArray<StandardLutRecord>,
): {
  added: StandardLutRecord[]
  changed: StandardLutRecord[]
  dropped: string[]
} {
  const stale = new Map(kept.map((lut) => [lut.id, lut]))
  const added: StandardLutRecord[] = []
  const changed: StandardLutRecord[] = []
  for (const lut of wanted) {
    const old = stale.get(lut.id)
    stale.delete(lut.id)
    if (old === undefined) added.push(lut)
    else if (SHELVED.some((key) => old[key] !== lut[key])) changed.push(lut)
  }
  return { added, changed, dropped: [...stale.keys()] }
}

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
    shelf: LutShelf,
    after: string | undefined,
    limit: number,
  ): Promise<LutRecord[]>
  findStandardByHash(contentHash: string): Promise<LutRecord | null>
  findById(id: string): Promise<LutRecord | null>
  /** Newest first. */
  listByOwner(ownerId: string): Promise<LutRecord[]>
  /** Refused with a ConflictError while a Document or Workflow uses the LUT, even to a delete that raced its change. */
  delete(id: string): Promise<void>
  /**
   * Makes the standard LUTs match these, as one change: adds, changes and
   * removes. One a Document or Workflow uses is kept when it is no longer
   * listed, so nothing loses its LUT.
   */
  syncStandard(luts: ReadonlyArray<StandardLutRecord>): Promise<void>
  /** How many LUTs, of any User, share the content hash (and so the file). */
  countByHash(contentHash: string): Promise<number>
}
