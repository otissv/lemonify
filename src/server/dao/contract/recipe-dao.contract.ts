import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createLutStep } from '@/features/luts/lut-step'
import { createGroupStep, createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'

import { ConflictError, NotFoundError, ValidationError } from '../../errors.ts'
import type { LutDao, UserLutRecord } from '../lut-dao.ts'
import type { RecipeDao, RecordedRecipeChange } from '../recipe-dao.ts'

export type RecipeFixture = {
  recipes: RecipeDao
  luts: LutDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const NOW = '2026-01-02T00:00:00.000Z'
const LATER = '2026-01-03T00:00:00.000Z'
const ANN = { lutId: 'warm', ownerId: 'ann' }

function lut(overrides: Partial<UserLutRecord> = {}): UserLutRecord {
  return {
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
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function adding(
  step: PipelineStep,
  overrides: Partial<RecordedRecipeChange> = {},
): RecordedRecipeChange {
  return {
    ...ANN,
    expectedRevision: 0,
    steps: [step],
    patch: {
      forward: { type: 'add-step', step, index: 0 },
      inverse: { type: 'remove-step', stepId: step.id },
    },
    maxEntries: 100,
    now: NOW,
    ...overrides,
  }
}

/** Every RecipeDao, with the LutDao whose LUTs its recipes belong to, must pass these. */
export function recipeDaoContract(
  implementation: string,
  create: () => Promise<RecipeFixture>,
): void {
  describe(`RecipeDao (${implementation})`, () => {
    let fixture: RecipeFixture

    beforeEach(async () => {
      fixture = await create()
      await fixture.seedUser('ann')
      await fixture.seedUser('bea')
      await fixture.luts.insert(lut())
      await fixture.luts.insert(lut({ id: 'cold', name: 'Cold' }))
    })

    afterEach(async () => {
      await fixture.close()
    })

    it('holds nothing until the first change, which makes the recipe', async () => {
      const step = createSharpStep('negate')
      expect(await fixture.recipes.find(ANN)).toBeNull()

      const changed = await fixture.recipes.applyChange(adding(step))

      expect(changed).toEqual({
        ...ANN,
        steps: [step],
        revision: 1,
        historyCursor: 1,
        createdAt: NOW,
        updatedAt: NOW,
      })
      expect(await fixture.recipes.find(ANN)).toEqual(changed)
      expect(await fixture.luts.findById('warm')).toEqual(lut())
    })

    it('keeps each person’s recipe of the same LUT apart', async () => {
      const step = createSharpStep('negate')
      await fixture.recipes.applyChange(adding(step))

      expect(
        await fixture.recipes.find({ lutId: 'warm', ownerId: 'bea' }),
      ).toBeNull()
      const theirs = await fixture.recipes.applyChange(
        adding(createSharpStep('greyscale'), { ownerId: 'bea' }),
      )
      expect(theirs.revision).toBe(1)
      expect((await fixture.recipes.find(ANN))?.steps).toEqual([step])
    })

    it('refuses a change made on another revision, and changes nothing', async () => {
      const step = createSharpStep('negate')
      await expect(
        fixture.recipes.applyChange(adding(step, { expectedRevision: 3 })),
      ).rejects.toThrow(ConflictError)
      expect(await fixture.recipes.find(ANN)).toBeNull()

      await fixture.recipes.applyChange(adding(step))
      await expect(
        fixture.recipes.applyChange(adding(createSharpStep('gamma'))),
      ).rejects.toMatchObject({ code: 'out_of_date' })
      expect((await fixture.recipes.find(ANN))?.steps).toEqual([step])
    })

    it('lets one of two first changes made at once in, and refuses the other', async () => {
      const outcomes = await Promise.allSettled([
        fixture.recipes.applyChange(adding(createSharpStep('negate'))),
        fixture.recipes.applyChange(adding(createSharpStep('gamma'))),
      ])

      const states = outcomes.map(({ status }) => status)
      expect(states.sort()).toEqual(['fulfilled', 'rejected'])
      expect((await fixture.recipes.find(ANN))?.revision).toBe(1)
    })

    it('moves back and forward through its history, which a new change cuts short', async () => {
      const first = createSharpStep('negate')
      const second = createSharpStep('gamma')
      const { patch } = adding(first)
      await fixture.recipes.applyChange(adding(first))
      expect((await fixture.recipes.findEntry(ANN, 0))?.patch).toEqual(patch)
      expect(await fixture.recipes.findEntry(ANN, 1)).toBeNull()

      const undone = await fixture.recipes.moveCursor({
        ...ANN,
        expectedRevision: 1,
        steps: [],
        cursor: 0,
        now: LATER,
      })
      expect(undone).toMatchObject({
        steps: [],
        revision: 2,
        historyCursor: 0,
        createdAt: NOW,
        updatedAt: LATER,
      })
      expect(await fixture.recipes.listEntries(ANN, 0, 9)).toHaveLength(1)

      await fixture.recipes.applyChange(adding(second, { expectedRevision: 2 }))
      const entries = await fixture.recipes.listEntries(ANN, 0, 9)
      expect(entries.map(({ patch: { forward } }) => forward)).toEqual([
        adding(second).patch.forward,
      ])
    })

    it('forgets the oldest changes beyond the most it keeps', async () => {
      for (const revision of [0, 1, 2]) {
        await fixture.recipes.applyChange(
          adding(createSharpStep('negate'), {
            expectedRevision: revision,
            maxEntries: 2,
          }),
        )
      }
      const entries = await fixture.recipes.listEntries(ANN, 0, 9)
      expect(entries.map(({ position }) => position)).toEqual([1, 2])
    })

    it('goes with its LUT, history and all', async () => {
      await fixture.recipes.applyChange(adding(createLutStep('warm')))

      expect(await fixture.luts.deleteUnused('ann', ['warm'])).toEqual(['warm'])

      expect(await fixture.recipes.find(ANN)).toBeNull()
      expect(await fixture.recipes.listEntries(ANN, 0, 9)).toEqual([])
      await expect(
        fixture.recipes.applyChange(adding(createSharpStep('negate'))),
      ).rejects.toThrow(NotFoundError)
    })

    it('keeps a LUT its steps use from being deleted, and says whose recipe does', async () => {
      const group = createGroupStep([createLutStep('cold')])
      await fixture.recipes.applyChange(adding(group))

      expect(await fixture.luts.recipesUsing('ann', 'cold')).toEqual([
        { id: 'warm', name: 'Warm' },
      ])
      expect(await fixture.luts.recipesUsing('bea', 'cold')).toEqual([])
      expect(await fixture.luts.recipesUsing('ann', 'warm')).toEqual([])
      expect(await fixture.luts.deleteUnused('ann', ['cold'])).toEqual([])
      await expect(fixture.luts.delete('cold')).rejects.toThrow(ConflictError)

      await fixture.recipes.moveCursor({
        ...ANN,
        expectedRevision: 1,
        steps: [],
        cursor: 0,
        now: LATER,
      })
      expect(await fixture.luts.deleteUnused('ann', ['cold'])).toEqual(['cold'])
      await expect(
        fixture.recipes.moveCursor({
          ...ANN,
          expectedRevision: 2,
          steps: [group],
          cursor: 1,
          now: LATER,
        }),
      ).rejects.toThrow(ValidationError)
    })

    it('keeps a standard LUT with a recipe, or used in one, when the catalogue drops it', async () => {
      const shipped = await fixture.luts.listPage(
        { ownerId: null, words: [] },
        'name',
        { limit: 3, descending: false },
      )
      const [edited, used, plain] = shipped.map((item) => item.lut.id)
      if (edited === undefined || used === undefined || plain === undefined) {
        throw new Error('Too few standard LUTs.')
      }
      await fixture.recipes.applyChange(
        adding(createLutStep(used), { lutId: edited }),
      )

      await fixture.luts.syncStandard([])

      expect(await fixture.luts.findById(edited)).not.toBeNull()
      expect(await fixture.luts.findById(used)).not.toBeNull()
      expect(await fixture.luts.findById(plain)).toBeNull()
    })
  })
}
