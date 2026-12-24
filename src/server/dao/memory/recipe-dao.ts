import { stepLutIds } from '@/features/luts/lut-ids'

import { ConflictError, NotFoundError, ValidationError } from '../../errors.ts'
import { MISSING_LUT_MESSAGE } from '../lut-dao.ts'
import { STALE_RECIPE_MESSAGE } from '../recipe-dao.ts'
import type {
  MovedRecipeCursor,
  RecipeDao,
  RecipeEntryRecord,
  RecipeKey,
  RecipeRecord,
  RecordedRecipeChange,
} from '../recipe-dao.ts'
import { entriesBetween, withEntry } from './edit-history.ts'
import { recipeKeyOf } from './store.ts'
import type { MemoryStore } from './store.ts'

/** Recipes in memory, in the store's shared data so one goes with its LUT, as the database's foreign keys keep it. */
export class MemoryRecipeDao implements RecipeDao {
  readonly #store: MemoryStore

  constructor(store: MemoryStore) {
    this.#store = store
  }

  async find(key: RecipeKey): Promise<RecipeRecord | null> {
    const stored = this.#store.recipes.get(recipeKeyOf(key))
    return stored === undefined ? null : structuredClone(stored.recipe)
  }

  async applyChange(change: RecordedRecipeChange): Promise<RecipeRecord> {
    const { lutId, ownerId, steps, patch, maxEntries, now } = change
    if (!this.#store.luts.has(lutId)) {
      throw new NotFoundError(MISSING_LUT_MESSAGE)
    }
    const held = this.#store.recipes.get(recipeKeyOf(change))
    const recipe = held?.recipe ?? {
      lutId,
      ownerId,
      steps,
      revision: 0,
      historyCursor: 0,
      createdAt: now,
      updatedAt: now,
    }
    const position = recipe.historyCursor
    const entries = withEntry(
      held?.entries ?? [],
      { position, patch: structuredClone(patch), createdAt: now },
      maxEntries,
    )
    return this.#save(recipe, entries, change, position + 1)
  }

  async moveCursor(move: MovedRecipeCursor): Promise<RecipeRecord> {
    const held = this.#store.recipes.get(recipeKeyOf(move))
    if (held === undefined) throw new NotFoundError(MISSING_LUT_MESSAGE)
    return this.#save(held.recipe, held.entries, move, move.cursor)
  }

  #save(
    recipe: RecipeRecord,
    entries: RecipeEntryRecord[],
    write: Pick<MovedRecipeCursor, 'expectedRevision' | 'steps' | 'now'>,
    historyCursor: number,
  ): RecipeRecord {
    if (recipe.revision !== write.expectedRevision) {
      throw new ConflictError(STALE_RECIPE_MESSAGE, {
        code: 'out_of_date',
        field: 'revision',
      })
    }
    const next: RecipeRecord = {
      ...recipe,
      steps: structuredClone(write.steps),
      revision: recipe.revision + 1,
      historyCursor,
      updatedAt: write.now,
    }
    this.#store.recipes.set(recipeKeyOf(recipe), {
      recipe: next,
      entries,
      usedLuts: this.#usedLuts(next),
    })
    return structuredClone(next)
  }

  #usedLuts({ lutId, steps }: RecipeRecord): Set<string> {
    const used = new Set(stepLutIds(steps))
    used.delete(lutId)
    for (const id of used) {
      if (!this.#store.luts.has(id)) {
        throw new ValidationError(MISSING_LUT_MESSAGE)
      }
    }
    return used
  }

  #entries(key: RecipeKey): RecipeEntryRecord[] {
    return this.#store.recipes.get(recipeKeyOf(key))?.entries ?? []
  }

  async findEntry(
    key: RecipeKey,
    position: number,
  ): Promise<RecipeEntryRecord | null> {
    const [found] = entriesBetween(this.#entries(key), position, position + 1)
    return found === undefined ? null : structuredClone(found)
  }

  async listEntries(
    key: RecipeKey,
    from: number,
    to: number,
  ): Promise<RecipeEntryRecord[]> {
    return structuredClone(entriesBetween(this.#entries(key), from, to))
  }
}
