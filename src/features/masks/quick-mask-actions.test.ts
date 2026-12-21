import { beforeEach, describe, expect, it, vi } from 'vitest'

import { addMaskPart, paintMaskStroke } from '@/features/masks/mask-actions'
import type { MaskTarget } from '@/features/layer-tools/layer-target'
import type { Selection } from '@/features/painting/selection'
import type { Stroke } from '@/features/painting/stroke'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/features/documents/browser-plan-inputs', () => ({
  planInputCache: { addStroke: vi.fn().mockResolvedValue(undefined) },
}))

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

function quickMaskTarget(): MaskTarget {
  const view = documentView()
  const [base, ...rest] = view.pipeline.steps
  if (base === undefined || !isPixelLayer(base)) throw new Error('No layer.')
  const layer = { ...base, selection: SELECTION }
  loadDocumentIntoEditor({
    ...view,
    pipeline: { ...view.pipeline, steps: [layer, ...rest] },
  })
  return { kind: 'mask', of: 'selection', step: layer }
}

function stroke(colour: string): Stroke {
  return {
    id: crypto.randomUUID(),
    tool: 'paint',
    colour,
    brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [1, 1, 1],
      [3, 1, 1],
    ],
    clip: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
  }
}

function sentSelection(): Selection {
  const [, change] = vi.mocked(applyEdit).mock.calls.at(-1) ?? []
  if (change?.type !== 'set-selection' || change.selection === null)
    throw new Error('No selection was set.')
  return change.selection
}

describe('the mask tools in Quick Mask edit the selection (masks decision 13)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockClear()
  })

  it('paints a brush stroke on the selection as one set-selection change', async () => {
    const target = quickMaskTarget()
    const white = stroke('#ffffff')

    expect(await paintMaskStroke(DOCUMENT_ID, target, white)).toBe(true)

    expect(applyEdit).toHaveBeenCalledTimes(1)
    expect(sentSelection().steps).toEqual([
      {
        op: 'shape',
        mode: 'add',
        strength: 100,
        shape: {
          kind: 'mask',
          mask: expect.objectContaining({
            painting: [expect.objectContaining({ id: white.id })],
          }),
        },
      },
    ])
  })

  it('adds a shape to the selection as one change, and refuses a stroke that is not grey, sending nothing', async () => {
    const target = quickMaskTarget()

    expect(
      addMaskPart(DOCUMENT_ID, target, {
        op: 'shape',
        mode: 'subtract',
        strength: 100,
        shape: { kind: 'rectangle', from: [1, 1], to: [2, 2] },
      }),
    ).toBe('')
    expect(JSON.stringify(sentSelection())).toContain('"subtract"')

    vi.mocked(applyEdit).mockClear()
    expect(await paintMaskStroke(DOCUMENT_ID, target, stroke('#ff0000'))).toBe(
      false,
    )
    expect(applyEdit).not.toHaveBeenCalled()
  })
})
