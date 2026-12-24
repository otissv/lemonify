import type { Knex } from 'knex'
import { z } from 'zod'

import { stepLutIds } from '@/features/luts/lut-ids'
import { HistoryPatchSchema } from '@/features/pipeline/document-change'
import { PipelineStepSchema } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'

import {
  ConflictError,
  DataIntegrityError,
  NotFoundError,
} from '../../errors.ts'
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
import { entriesBetween, entryAt, recordEntry } from './edit-history.ts'
import type { HistoryPlace } from './edit-history.ts'
import { linkLuts } from './lut-links.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

type RecipeRow = {
  lut_id: string
  owner_id: string
  steps: string
  revision: number
  history_cursor: number
  created_at: string
  updated_at: string
}

type EntryRow = { position: number; patch: string; created_at: string }

const UNREADABLE = 'The saved recipe of this LUT could not be read.'

const StepsSchema = z.array(PipelineStepSchema)

function parsed<TSchema extends z.ZodType>(
  schema: TSchema,
  text: string,
): z.output<TSchema> {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE, { cause: error })
  }
  const result = schema.safeParse(json)
  if (!result.success) {
    throw new DataIntegrityError(UNREADABLE, { cause: result.error })
  }
  return result.data
}

function toRecipe(row: RecipeRow): RecipeRecord {
  return {
    lutId: row.lut_id,
    ownerId: row.owner_id,
    steps: parsed(StepsSchema, row.steps),
    revision: row.revision,
    historyCursor: row.history_cursor,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toEntry(row: EntryRow): RecipeEntryRecord {
  return {
    position: row.position,
    patch: parsed(HistoryPatchSchema, row.patch),
    createdAt: row.created_at,
  }
}

function rowKey({ lutId, ownerId }: RecipeKey): {
  lut_id: string
  owner_id: string
} {
  return { lut_id: lutId, owner_id: ownerId }
}

function historyOf(key: RecipeKey): HistoryPlace {
  return { table: 'lut_recipe_history', holder: rowKey(key) }
}

/** Makes the recipe the first change is made on, unless it is there already. */
async function ensureRecipe(
  trx: Knex.Transaction,
  change: RecordedRecipeChange,
): Promise<void> {
  try {
    await trx('lut_recipes')
      .insert({
        ...rowKey(change),
        steps: JSON.stringify(change.steps),
        revision: 0,
        history_cursor: 0,
        created_at: change.now,
        updated_at: change.now,
      })
      .onConflict(['lut_id', 'owner_id'])
      .ignore()
  } catch (error) {
    if (!isForeignKeyViolation(error)) throw error
    throw new NotFoundError(MISSING_LUT_MESSAGE, { cause: error })
  }
}

/** Reads the row and locks it until the transaction ends, so a second change to it waits and then sees this one's revision. */
async function lockedRow(
  trx: Knex.Transaction,
  key: RecipeKey,
  expectedRevision: number,
): Promise<RecipeRow> {
  const row: RecipeRow | undefined = await trx('lut_recipes')
    .where(rowKey(key))
    .forUpdate()
    .first()
  if (row === undefined) throw new NotFoundError(MISSING_LUT_MESSAGE)
  if (row.revision !== expectedRevision) {
    throw new ConflictError(STALE_RECIPE_MESSAGE, {
      code: 'out_of_date',
      field: 'revision',
    })
  }
  return row
}

type WrittenSteps = RecipeKey & {
  steps: PipelineStep[]
  revision: number
  cursor: number
  now: string
}

/** Writes the steps and links the other LUTs they use; the recipe's own LUT needs no link, since the recipe goes with it. */
async function writeSteps(
  trx: Knex.Transaction,
  { steps, revision, cursor, now, ...key }: WrittenSteps,
): Promise<RecipeRecord> {
  await linkLuts(
    trx,
    {
      table: 'recipe_luts',
      holder: { recipe_lut_id: key.lutId, owner_id: key.ownerId },
    },
    stepLutIds(steps).filter((id) => id !== key.lutId),
  )
  const [row]: RecipeRow[] = await trx('lut_recipes')
    .where(rowKey(key))
    .update({
      steps: JSON.stringify(steps),
      revision,
      history_cursor: cursor,
      updated_at: now,
    })
    .returning('*')
  if (row === undefined) throw new NotFoundError(MISSING_LUT_MESSAGE)
  return toRecipe(row)
}

export class PostgresRecipeDao implements RecipeDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async find(key: RecipeKey): Promise<RecipeRecord | null> {
    const row: RecipeRow | undefined = await this.#database('lut_recipes')
      .where(rowKey(key))
      .first()
    return row === undefined ? null : toRecipe(row)
  }

  applyChange(change: RecordedRecipeChange): Promise<RecipeRecord> {
    const { lutId, ownerId, expectedRevision, steps, now } = change
    return this.#database.transaction(async (trx) => {
      await ensureRecipe(trx, change)
      const row = await lockedRow(trx, change, expectedRevision)
      const cursor = await recordEntry(trx, historyOf(change), {
        position: row.history_cursor,
        patch: change.patch,
        maxEntries: change.maxEntries,
        now,
      })
      const revision = row.revision + 1
      return writeSteps(trx, { lutId, ownerId, steps, revision, cursor, now })
    })
  }

  moveCursor(move: MovedRecipeCursor): Promise<RecipeRecord> {
    const { lutId, ownerId, expectedRevision, steps, cursor, now } = move
    return this.#database.transaction(async (trx) => {
      const row = await lockedRow(trx, move, expectedRevision)
      const revision = row.revision + 1
      return writeSteps(trx, { lutId, ownerId, steps, revision, cursor, now })
    })
  }

  async findEntry(
    key: RecipeKey,
    position: number,
  ): Promise<RecipeEntryRecord | null> {
    const row = await entryAt<EntryRow>(
      this.#database,
      historyOf(key),
      position,
    )
    return row === undefined ? null : toEntry(row)
  }

  async listEntries(
    key: RecipeKey,
    from: number,
    to: number,
  ): Promise<RecipeEntryRecord[]> {
    const rows = await entriesBetween<EntryRow>(
      this.#database,
      historyOf(key),
      from,
      to,
    )
    return rows.map(toEntry)
  }
}
