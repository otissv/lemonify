import type { LutDimension } from '@/features/luts/lut'

import type { PageRequest } from '../lists/page.ts'

/** Why the database refused to delete a LUT: a document, workflow or recipe links it. */
export const LUT_IN_USE_MESSAGE =
  'This LUT is used by a document, a workflow or the recipe of another LUT. Remove it from there first.'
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

/** Which LUTs a list holds. */
export type LutsAsked = {
  /** A person's own; null for the standard ones. */
  ownerId: string | null
  /** Those whose name holds every word. */
  words: ReadonlyArray<string>
  /** Of the standard ones, a category, a subcategory or both. */
  category?: string | undefined
  subcategory?: string | undefined
}

/** What a list of LUTs is sorted on. Numbers in names count as numbers. */
export type LutOrder = 'createdAt' | 'name'

/** A LUT of a list, with the value the list is sorted on. */
export type LutListItem = { lut: LutRecord; key: string }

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
  /** Stores the LUT, or returns the User's own one with the same name and content hash, so the same file added twice is one LUT (LUT lab decision 10). */
  insert(lut: UserLutRecord): Promise<{ lut: LutRecord; created: boolean }>
  /** The asked-for page of a list. */
  listPage(
    asked: LutsAsked,
    order: LutOrder,
    request: PageRequest,
  ): Promise<LutListItem[]>
  count(asked: LutsAsked): Promise<number>
  /** The ids of every LUT of a list, in its order. */
  matching(
    asked: LutsAsked,
    order: LutOrder,
    descending: boolean,
  ): Promise<string[]>
  /** Those among the ids that the User can use, their own and standard ones, in no order. */
  findUsable(userId: string, ids: ReadonlyArray<string>): Promise<LutRecord[]>
  /** The LUTs whose recipe, as this person has it, uses the LUT in a step; a recipe that uses its own LUT is left out. */
  recipesUsing(
    ownerId: string,
    lutId: string,
  ): Promise<Array<Pick<LutRecord, 'id' | 'name'>>>
  findById(id: string): Promise<LutRecord | null>
  /** Refused with a ConflictError while a Document, a Workflow or the recipe of another LUT uses the LUT, even to a delete that raced its change. The LUT's own recipes go with it. */
  delete(id: string): Promise<void>
  /** Deletes those of the User's own that nothing uses, and gives their ids. */
  deleteUnused(ownerId: string, ids: ReadonlyArray<string>): Promise<string[]>
  /**
   * Makes the standard LUTs match these, as one change: adds, changes and
   * removes. One a Document, Workflow or recipe uses, or that has a recipe, is
   * kept when it is no longer listed, so nothing loses its LUT.
   */
  syncStandard(luts: ReadonlyArray<StandardLutRecord>): Promise<void>
  /** How many LUTs, of any User, share the content hash (and so the file). */
  countByHash(contentHash: string): Promise<number>
}
