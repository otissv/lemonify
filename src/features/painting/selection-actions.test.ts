import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import type { Selection } from './selection'
import {
  SELECT_ACTIONS,
  canRunSelectAction,
  runSelectAction,
} from './selection-actions'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const client = createQueryClient()
const LAYER_ID = baseLayer('any').id
const SELECTION: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [5, 5] },
    },
  ],
}

function load(selection?: Selection): void {
  const view = documentView()
  const [base, ...rest] = view.pipeline.steps
  if (base === undefined || !isPixelLayer(base)) throw new Error('No layer.')
  loadDocumentIntoEditor({
    ...view,
    pipeline: {
      ...view.pipeline,
      steps: [selection === undefined ? base : { ...base, selection }, ...rest],
    },
  })
  useUiStore.getState().selectStep(DOCUMENT_ID, LAYER_ID)
}

describe('the Select menu (painting decisions 37, 38 and 41)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockClear()
  })

  it('selects all of the layer over the canvas, whatever is selected', () => {
    load()
    expect(canRunSelectAction(SELECT_ACTIONS.all, DOCUMENT_ID)).toBe(true)

    runSelectAction(client, SELECT_ACTIONS.all, DOCUMENT_ID)

    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'set-selection',
      stepId: LAYER_ID,
      selection: {
        steps: [
          {
            op: 'shape',
            mode: 'add',
            strength: 100,
            shape: { kind: 'lasso', points: expect.any(Array) },
          },
        ],
      },
    })
  })

  it('deselects, inverts and deletes only when something is selected', () => {
    load()
    for (const id of [
      SELECT_ACTIONS.deselect,
      SELECT_ACTIONS.invert,
      SELECT_ACTIONS.feather,
      SELECT_ACTIONS.grow,
      SELECT_ACTIONS.shrink,
      SELECT_ACTIONS.delete,
    ]) {
      expect(canRunSelectAction(id, DOCUMENT_ID)).toBe(false)
    }

    load(SELECTION)
    runSelectAction(client, SELECT_ACTIONS.invert, DOCUMENT_ID)
    runSelectAction(client, SELECT_ACTIONS.deselect, DOCUMENT_ID)

    expect(applyEdit).toHaveBeenNthCalledWith(1, DOCUMENT_ID, {
      type: 'set-selection',
      stepId: LAYER_ID,
      selection: { steps: [...SELECTION.steps, { op: 'invert' }] },
    })
    expect(applyEdit).toHaveBeenNthCalledWith(2, DOCUMENT_ID, {
      type: 'set-selection',
      stepId: LAYER_ID,
      selection: null,
    })
  })

  it('deletes the selected pixels with a clear stroke made under the selection', () => {
    load(SELECTION)

    runSelectAction(client, SELECT_ACTIONS.delete, DOCUMENT_ID)

    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'add-stroke',
      stepId: LAYER_ID,
      stroke: expect.objectContaining({ tool: 'clear', selection: SELECTION }),
    })
  })

  it('asks how much to feather, grow or shrink by', () => {
    load(SELECTION)

    runSelectAction(client, SELECT_ACTIONS.grow, DOCUMENT_ID)

    expect(useUiStore.getState().selectionAmount).toEqual({
      documentId: DOCUMENT_ID,
      stepId: LAYER_ID,
      op: 'grow',
    })
    expect(applyEdit).not.toHaveBeenCalled()
  })

  it('opens Select and Mask on the selected layer once something is selected (masks decision 13)', () => {
    load()
    expect(canRunSelectAction(SELECT_ACTIONS.refine, DOCUMENT_ID)).toBe(false)
    load(SELECTION)
    expect(canRunSelectAction(SELECT_ACTIONS.refine, DOCUMENT_ID)).toBe(true)

    runSelectAction(client, SELECT_ACTIONS.refine, DOCUMENT_ID)

    expect(useUiStore.getState().selectAndMask).toEqual({
      documentId: DOCUMENT_ID,
      stepId: LAYER_ID,
    })
  })

  it('opens Color Range on the selected pixel layer, with or without a selection (masks decision 13)', () => {
    load()
    expect(canRunSelectAction(SELECT_ACTIONS.colourRange, DOCUMENT_ID)).toBe(
      true,
    )

    runSelectAction(client, SELECT_ACTIONS.colourRange, DOCUMENT_ID)

    expect(useUiStore.getState().colourRange).toEqual({
      documentId: DOCUMENT_ID,
      stepId: LAYER_ID,
    })
  })

  it('turns Quick Mask on and off on the selected pixel layer, selection or none (masks decision 13)', () => {
    load()
    expect(canRunSelectAction(SELECT_ACTIONS.quickMask, DOCUMENT_ID)).toBe(true)

    runSelectAction(client, SELECT_ACTIONS.quickMask, DOCUMENT_ID)
    expect(useUiStore.getState().quickMask[DOCUMENT_ID]).toBe(true)
    runSelectAction(client, SELECT_ACTIONS.quickMask, DOCUMENT_ID)
    expect(useUiStore.getState().quickMask[DOCUMENT_ID]).toBe(false)
  })

  it('does nothing on a step that is not a pixel layer', () => {
    load(SELECTION)
    useUiStore.getState().selectStep(DOCUMENT_ID, 'no-such-step')

    expect(canRunSelectAction(SELECT_ACTIONS.all, DOCUMENT_ID)).toBe(false)
  })
})
