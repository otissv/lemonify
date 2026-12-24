import { beforeEach, describe, expect, it } from 'vitest'

import { createLutStep } from '@/features/luts/lut-step'
import type { RecipeView } from '@/features/luts/recipe-view'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'

import type { LutRecord } from '../dao/lut-dao'
import { MemoryLutDao } from '../dao/memory/lut-dao'
import { MemoryRecipeDao } from '../dao/memory/recipe-dao'
import { MemoryStore } from '../dao/memory/store'
import { ConflictError, NotFoundError, ValidationError } from '../errors'
import { FixedClock, RecordingPublisher } from '../testing/fakes'
import { RecipeService } from './recipe-service'

const ANN = { userId: 'ann', name: 'Ann' }
const BEA = { userId: 'bea', name: 'Bea' }
const CREATED = '2026-01-01T00:00:00.000Z'

let memory: MemoryStore
let changes: RecordingPublisher
let service: RecipeService

function keep(overrides: Partial<LutRecord>): LutRecord {
  const lut: LutRecord = {
    id: 'warm',
    ownerId: 'ann',
    category: null,
    subcategory: null,
    description: null,
    contentHash: 'a'.repeat(64),
    name: 'Warm',
    dimension: 3,
    size: 33,
    bytes: 431_280,
    createdAt: CREATED,
    ...overrides,
  }
  memory.luts.set(lut.id, lut)
  return lut
}

beforeEach(() => {
  memory = new MemoryStore()
  changes = new RecordingPublisher()
  service = new RecipeService({
    recipes: new MemoryRecipeDao(memory),
    luts: new MemoryLutDao(memory),
    clock: new FixedClock(),
    changes,
  })
  keep({})
})

function add(
  recipe: RecipeView,
  step: PipelineStep,
  actor = ANN,
): Promise<RecipeView> {
  return service.change(actor, recipe.id, {
    revision: recipe.revision,
    change: { type: 'add-step', step, index: recipe.steps.length },
  })
}

describe('RecipeService.get', () => {
  it('starts from the LUT itself, the same each time it is read, and keeps nothing', async () => {
    const recipe = await service.get(ANN, 'warm')

    expect(recipe).toMatchObject({
      id: 'warm',
      name: 'Warm',
      revision: 0,
      canUndo: false,
      canRedo: false,
      updatedAt: CREATED,
    })
    expect(recipe.steps).toEqual([
      { ...createLutStep('warm'), id: recipe.steps[0]?.id },
    ])
    expect(await service.get(ANN, 'warm')).toEqual(recipe)
    expect(memory.recipes.size).toBe(0)
  })

  it('is only for those who can use the LUT', async () => {
    const step = createSharpStep('negate')
    const change = { type: 'add-step', step, index: 0 }
    for (const id of ['warm', 'none']) {
      for (const refused of [
        service.get(BEA, id),
        service.change(BEA, id, { revision: 0, change }),
        service.undo(BEA, id, { revision: 0 }),
        service.redo(BEA, id, { revision: 0 }),
      ]) {
        await expect(refused).rejects.toThrow(NotFoundError)
      }
    }
    expect(changes.eventsFor('ann')).toEqual([])
  })

  it('gives each person their own recipe of a standard LUT', async () => {
    keep({ id: 'standard-fry', ownerId: null, name: 'Fry' })
    await add(await service.get(ANN, 'standard-fry'), createSharpStep('negate'))

    expect((await service.get(ANN, 'standard-fry')).steps).toHaveLength(2)
    expect((await service.get(BEA, 'standard-fry')).steps).toHaveLength(1)
    expect(changes.eventsFor('bea')).toEqual([])
  })
})

describe('RecipeService.change', () => {
  it('keeps the change, leaves the LUT as it was and tells the tabs', async () => {
    const before = { ...memory.luts.get('warm') }
    const step = createSharpStep('negate')

    const changed = await add(await service.get(ANN, 'warm'), step)

    expect(changed).toMatchObject({ revision: 1, canUndo: true })
    expect(changed.steps[1]).toEqual(step)
    expect(await service.get(ANN, 'warm')).toEqual(changed)
    expect(memory.luts.get('warm')).toEqual(before)
    expect(changes.eventsFor('ann')).toEqual([
      {
        type: 'recipe.updated',
        lutId: 'warm',
        revision: 1,
        updatedAt: changed.updatedAt,
      },
    ])
  })

  it('says nothing when nothing changed', async () => {
    const recipe = await service.get(ANN, 'warm')
    const stepId = recipe.steps[0]?.id ?? ''
    const same = await service.change(ANN, 'warm', {
      revision: 0,
      change: { type: 'set-enabled', stepId, enabled: true },
    })
    expect(same).toEqual(recipe)
    expect(changes.eventsFor('ann')).toEqual([])
  })

  it('refuses one made on an older revision', async () => {
    const recipe = await service.get(ANN, 'warm')
    await add(recipe, createSharpStep('negate'))
    await expect(add(recipe, createSharpStep('gamma'))).rejects.toThrow(
      ConflictError,
    )
  })

  it('refuses a step a LUT cannot hold, and a LUT that is not the person’s', async () => {
    keep({ id: 'theirs', ownerId: 'bea' })
    const recipe = await service.get(ANN, 'warm')
    for (const step of [
      createSharpStep('blur'),
      createLutStep('theirs'),
      createLutStep('none'),
    ]) {
      await expect(add(recipe, step)).rejects.toThrow(ValidationError)
    }
    await expect(
      service.change(ANN, 'warm', { revision: 0, change: { type: 'nope' } }),
    ).rejects.toThrow(ValidationError)
    expect(memory.recipes.size).toBe(0)
  })

  it('leaves the recipe of another LUT with the same colours alone', async () => {
    keep({ id: 'copy', name: 'Copy' })
    await add(await service.get(ANN, 'warm'), createSharpStep('negate'))
    expect((await service.get(ANN, 'copy')).revision).toBe(0)
  })
})

describe('RecipeService undo and redo', () => {
  it('takes the last change back and makes it again', async () => {
    const start = await service.get(ANN, 'warm')
    const changed = await add(start, createSharpStep('negate'))

    const undone = await service.undo(ANN, 'warm', { revision: 1 })
    expect(undone).toMatchObject({ revision: 2, canUndo: false, canRedo: true })
    expect(undone.steps).toEqual(start.steps)

    const redone = await service.redo(ANN, 'warm', { revision: 2 })
    expect(redone).toMatchObject({ revision: 3, canUndo: true, canRedo: false })
    expect(redone.steps).toEqual(changed.steps)
    expect(changes.eventsFor('ann')).toHaveLength(3)
  })

  it('says when there is nothing to undo or redo', async () => {
    await expect(
      service.undo(ANN, 'warm', { revision: 0 }),
    ).rejects.toMatchObject({ code: 'nothing_to_undo' })
    await expect(
      service.redo(ANN, 'warm', { revision: 0 }),
    ).rejects.toMatchObject({ code: 'nothing_to_redo' })
  })
})
