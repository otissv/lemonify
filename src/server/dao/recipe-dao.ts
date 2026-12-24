import type { HistoryPatch } from '@/features/pipeline/document-change'
import type { PipelineStep } from '@/features/pipeline/pipeline'

export const STALE_RECIPE_MESSAGE =
  'The recipe of this LUT was changed somewhere else. Reload it to see the latest version.'

/** Which recipe: a person's own, of a LUT they can use. */
export type RecipeKey = { lutId: string; ownerId: string }

export type RecipeRecord = RecipeKey & {
  steps: PipelineStep[]
  revision: number
  /** The position the next change will take; entries below it are applied. */
  historyCursor: number
  createdAt: string
  updatedAt: string
}

export type RecipeEntryRecord = {
  position: number
  patch: HistoryPatch
  createdAt: string
}

export type RecordedRecipeChange = RecipeKey & {
  expectedRevision: number
  steps: PipelineStep[]
  patch: HistoryPatch
  maxEntries: number
  now: string
}

export type MovedRecipeCursor = RecipeKey & {
  expectedRevision: number
  steps: PipelineStep[]
  cursor: number
  now: string
}

/**
 * Storage for the recipes of LUTs. Each is linked to the other LUTs its steps
 * use, so none of them can be deleted while it does; a write that names one
 * that does not exist is refused with a ValidationError. A recipe goes with
 * its LUT.
 */
export interface RecipeDao {
  /** Null until the first change. */
  find(key: RecipeKey): Promise<RecipeRecord | null>
  /**
   * Writes the new steps, drops the undone entries, records the patch at the
   * cursor, trims the oldest entries beyond `maxEntries` and raises the
   * revision, all in one transaction. The first change, made on revision 0,
   * makes the recipe, and one refused leaves none. A ConflictError when `expectedRevision` is not the
   * stored one, and a NotFoundError when the LUT is gone.
   */
  applyChange(change: RecordedRecipeChange): Promise<RecipeRecord>
  /** Writes the steps an undo or redo produced and moves the cursor, with the same revision check. */
  moveCursor(move: MovedRecipeCursor): Promise<RecipeRecord>
  findEntry(key: RecipeKey, position: number): Promise<RecipeEntryRecord | null>
  /** The entries from position `from` up to but not including `to`, in order. */
  listEntries(
    key: RecipeKey,
    from: number,
    to: number,
  ): Promise<RecipeEntryRecord[]>
}
