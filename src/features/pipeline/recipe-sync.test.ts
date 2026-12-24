import { ORPCError } from '@orpc/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createLutStep } from '@/features/luts/lut-step'
import {
  changeRecipe,
  getRecipe,
  redoRecipe,
  undoRecipe,
} from '@/features/luts/luts-client'
import type { RecipeView } from '@/features/luts/recipe-view'
import type { HistoryPatch } from '@/features/pipeline/document-change'
import { EMPTY_EDIT_HISTORY } from '@/features/pipeline/edit-history'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import {
  applyEdit,
  applyWorkflowEdit,
  forgetGoneRecipes,
  loadRecipe,
  reconcilePipeline,
  redoEdit,
  undoEdit,
} from '@/features/pipeline/pipeline-sync'
import { currentPipeline, usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/luts/luts-client', () => ({
  getRecipe: vi.fn(),
  changeRecipe: vi.fn(),
  undoRecipe: vi.fn(),
  redoRecipe: vi.fn(),
}))

const LUT_ID = 'lut-1'
const base = createLutStep(LUT_ID)
const negate = createSharpStep('negate')
const ADDED: HistoryPatch = {
  forward: { type: 'add-step', step: negate, index: 1 },
  inverse: { type: 'remove-step', stepId: negate.id },
}

function recipe(
  revision: number,
  steps: PipelineStep[],
  history: Partial<RecipeView['history']> = {},
): RecipeView {
  const { undo = [], redo = [] } = history
  return {
    id: LUT_ID,
    name: 'Film',
    steps,
    revision,
    canUndo: undo.length > 0,
    canRedo: redo.length > 0,
    history: { ...EMPTY_EDIT_HISTORY, undo, redo },
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

const shown = () => currentPipeline(usePipelineStore.getState(), LUT_ID)?.steps
const session = () => usePipelineStore.getState().sessions[LUT_ID]

beforeEach(async () => {
  resetStores()
  vi.resetAllMocks()
  vi.mocked(getRecipe).mockResolvedValue(recipe(0, [base]))
  await loadRecipe(LUT_ID)
})

describe('the recipe of a LUT in the editor', () => {
  it('is read once, however often it is opened', async () => {
    await loadRecipe(LUT_ID)

    expect(getRecipe).toHaveBeenCalledTimes(1)
    expect(shown()).toEqual([base])
  })

  it('shows an edit at once and sends it on the revision confirmed last', async () => {
    vi.mocked(changeRecipe).mockResolvedValue(
      recipe(1, [base, negate], { undo: [ADDED] }),
    )

    const done = applyEdit(LUT_ID, ADDED.forward)

    expect(shown()).toEqual([base, negate])
    await done
    expect(changeRecipe).toHaveBeenCalledWith(LUT_ID, {
      revision: 0,
      change: ADDED.forward,
    })
    expect(session()?.pending).toEqual([])
  })

  it('refuses a step a LUT cannot hold, and what only a workflow takes, without asking the server', async () => {
    await applyEdit(LUT_ID, {
      type: 'add-step',
      step: createSharpStep('blur'),
      index: 1,
    })
    expect(session()?.error).toBeDefined()
    await applyWorkflowEdit(LUT_ID, ADDED.forward)

    expect(changeRecipe).not.toHaveBeenCalled()
    expect(shown()).toEqual([base])
  })

  it('undoes and redoes at once, and the server confirms it', async () => {
    usePipelineStore
      .getState()
      .confirmRecipe(recipe(1, [base, negate], { undo: [ADDED] }), true)
    vi.mocked(undoRecipe).mockResolvedValue(
      recipe(2, [base], { redo: [ADDED] }),
    )
    vi.mocked(redoRecipe).mockResolvedValue(
      recipe(3, [base, negate], { undo: [ADDED] }),
    )

    const undone = undoEdit(LUT_ID)
    expect(shown()).toEqual([base])
    await undone
    expect(undoRecipe).toHaveBeenCalledWith(LUT_ID, { revision: 1 })
    await redoEdit(LUT_ID)

    expect(redoRecipe).toHaveBeenCalledWith(LUT_ID, { revision: 2 })
    expect(shown()).toEqual([base, negate])
  })

  it('makes its edit again on top of one from another tab', async () => {
    const gamma = createSharpStep('gamma')
    vi.mocked(changeRecipe)
      .mockRejectedValueOnce(new Error('Changed somewhere else.'))
      .mockResolvedValueOnce(recipe(2, [base, negate, gamma]))
    vi.mocked(getRecipe).mockResolvedValue(recipe(1, [base, gamma]))

    await applyEdit(LUT_ID, ADDED.forward)

    expect(changeRecipe).toHaveBeenLastCalledWith(LUT_ID, {
      revision: 1,
      change: ADDED.forward,
    })
    expect(session()?.confirmed.revision).toBe(2)
    expect(session()?.error).toBeUndefined()
  })

  it('is brought up to date when another tab changed it', async () => {
    vi.mocked(getRecipe).mockResolvedValue(recipe(1, [base, negate]))

    await reconcilePipeline(LUT_ID, {
      revision: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    expect(shown()).toEqual([base, negate])
  })
})

describe('forgetGoneRecipes', () => {
  it('lets go of a recipe whose LUT has gone', async () => {
    vi.mocked(getRecipe).mockRejectedValue(
      new ORPCError('not_found', { status: 404 }),
    )
    await forgetGoneRecipes()
    expect(session()).toBeUndefined()
  })

  it('keeps one whose LUT is still there, or could not be asked about', async () => {
    await forgetGoneRecipes()
    vi.mocked(getRecipe).mockRejectedValue(new Error('Offline.'))
    await forgetGoneRecipes()
    expect(session()).toBeDefined()
  })
})
