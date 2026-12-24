import { createHash } from 'node:crypto'

import { stepLutIds } from '@/features/luts/lut-ids'
import { createLutStep } from '@/features/luts/lut-step'
import {
  applyRecipeChange,
  planRecipeChange,
  recipePipeline,
} from '@/features/luts/recipe-change'
import {
  recipeEditSchema,
  recipeStepSchema,
} from '@/features/luts/recipe-requests'
import type { RecipeView } from '@/features/luts/recipe-view'
import { MAX_HISTORY_ENTRIES } from '@/features/pipeline/document-change'
import type { PipelineStep } from '@/features/pipeline/pipeline'

import { MISSING_LUT_MESSAGE, canUseLut } from '../dao/lut-dao.ts'
import type { LutDao, LutRecord } from '../dao/lut-dao.ts'
import { STALE_RECIPE_MESSAGE } from '../dao/recipe-dao.ts'
import type { RecipeDao, RecipeRecord } from '../dao/recipe-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock } from '../domain/clock.ts'
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { checkedInput } from './checked-input.ts'
import {
  EditStep,
  checkedChange,
  historyView,
  steppedThrough,
} from './edit-steps.ts'

const BAD_EDIT = 'That change is not valid.'

export type RecipeServiceDependencies = {
  recipes: RecipeDao
  luts: LutDao
  clock: Clock
  /** Tells the person's open tabs what changed. */
  changes: ChangePublisher
}

/** A LUT the person can use, and their recipe of it. */
type Opened = { lut: LutRecord; recipe: RecipeRecord }

/** The id of the step a LUT's recipe starts with: always the same, so a change can name the step before any recipe is kept. A version 8 UUID, made of the LUT's id. */
function startingStepId(lutId: string): string {
  const hash = createHash('sha256').update(lutId).digest('hex')
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `8${hash.slice(13, 16)}`,
    `a${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-')
}

/** What a LUT's recipe is before anyone edits it: the LUT itself, for steps to be added above. */
function startingRecipe(
  { id, createdAt }: LutRecord,
  ownerId: string,
): RecipeRecord {
  const base: PipelineStep = { ...createLutStep(id), id: startingStepId(id) }
  return {
    lutId: id,
    ownerId,
    steps: [base],
    revision: 0,
    historyCursor: 0,
    createdAt,
    updatedAt: createdAt,
  }
}

/**
 * The recipes of LUTs (LUT lab decision 2): each person's own list of colour
 * steps for a LUT they can use, their own or a standard one, edited and undone
 * as a document is. Editing a recipe never changes its LUT.
 */
export class RecipeService {
  readonly #deps: RecipeServiceDependencies

  constructor(deps: RecipeServiceDependencies) {
    this.#deps = deps
  }

  /** The person's recipe of a LUT. One never edited starts from the LUT itself, and is kept from its first change. */
  async get(actor: Actor, lutId: string): Promise<RecipeView> {
    return this.#view(await this.#opened(actor, lutId))
  }

  /** Makes one change as one Edit history entry, on the revision `input` names. */
  async change(
    actor: Actor,
    lutId: string,
    input: unknown,
  ): Promise<RecipeView> {
    const { revision, change } = checkedInput(recipeEditSchema, input, BAD_EDIT)
    const opened = await this.#current(actor, lutId, revision)
    const planned = checkedChange(() =>
      planRecipeChange(recipePipeline(opened.recipe.steps), change),
    )
    if (planned === null) return this.#view(opened)
    const { steps } = planned.pipeline
    await this.#requireUsable(actor, steps)
    const recipe = await this.#deps.recipes.applyChange({
      lutId,
      ownerId: actor.userId,
      expectedRevision: revision,
      steps,
      patch: planned.patch,
      maxEntries: MAX_HISTORY_ENTRIES,
      now: isoNow(this.#deps.clock),
    })
    return this.#changed({ lut: opened.lut, recipe })
  }

  /** Undoes the last change, on the revision `input` names. */
  undo(actor: Actor, lutId: string, input: unknown): Promise<RecipeView> {
    return this.#step(actor, lutId, input, EditStep.Undo)
  }

  /** Redoes the change undone last, on the revision `input` names. */
  redo(actor: Actor, lutId: string, input: unknown): Promise<RecipeView> {
    return this.#step(actor, lutId, input, EditStep.Redo)
  }

  async #step(
    actor: Actor,
    lutId: string,
    input: unknown,
    step: EditStep,
  ): Promise<RecipeView> {
    const { recipes, clock } = this.#deps
    const { revision } = checkedInput(recipeStepSchema, input, BAD_EDIT)
    const { lut, recipe } = await this.#current(actor, lutId, revision)
    const { change, cursor } = await steppedThrough(
      step,
      recipe.historyCursor,
      (position) => recipes.findEntry(recipe, position),
    )
    const { steps } = checkedChange(() =>
      applyRecipeChange(recipePipeline(recipe.steps), change),
    )
    await this.#requireUsable(actor, steps)
    const moved = await recipes.moveCursor({
      lutId,
      ownerId: actor.userId,
      expectedRevision: revision,
      steps,
      cursor,
      now: isoNow(clock),
    })
    return this.#changed({ lut, recipe: moved })
  }

  async #opened(actor: Actor, lutId: string): Promise<Opened> {
    const { luts, recipes } = this.#deps
    const lut = await luts.findById(lutId)
    if (!canUseLut(lut, actor.userId)) {
      throw new NotFoundError(MISSING_LUT_MESSAGE)
    }
    const kept = await recipes.find({ lutId, ownerId: actor.userId })
    return { lut, recipe: kept ?? startingRecipe(lut, actor.userId) }
  }

  /** The recipe, if it is still on the revision the caller saw. */
  async #current(
    actor: Actor,
    lutId: string,
    revision: number,
  ): Promise<Opened> {
    const opened = await this.#opened(actor, lutId)
    if (opened.recipe.revision !== revision) {
      throw new ConflictError(STALE_RECIPE_MESSAGE, {
        code: 'out_of_date',
        field: 'revision',
      })
    }
    return opened
  }

  /** Every LUT the steps use must be the person's own or a standard one. */
  async #requireUsable(
    actor: Actor,
    steps: ReadonlyArray<PipelineStep>,
  ): Promise<void> {
    for (const id of stepLutIds(steps)) {
      if (!canUseLut(await this.#deps.luts.findById(id), actor.userId)) {
        throw new ValidationError(MISSING_LUT_MESSAGE)
      }
    }
  }

  #changed(opened: Opened): Promise<RecipeView> {
    const { lutId, ownerId, revision, updatedAt } = opened.recipe
    this.#deps.changes.publish(ownerId, {
      type: 'recipe.updated',
      lutId,
      revision,
      updatedAt,
    })
    return this.#view(opened)
  }

  async #view({ lut, recipe }: Opened): Promise<RecipeView> {
    return {
      id: lut.id,
      name: lut.name,
      steps: recipe.steps,
      revision: recipe.revision,
      ...(await historyView(recipe.historyCursor, (from, to) =>
        this.#deps.recipes.listEntries(recipe, from, to),
      )),
      updatedAt: recipe.updatedAt,
    }
  }
}
