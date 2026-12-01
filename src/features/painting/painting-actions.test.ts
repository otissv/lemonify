import { beforeEach, describe, expect, it, vi } from 'vitest'

import { planInputCache } from '@/features/documents/browser-plan-inputs'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { Stroke } from '@/features/painting/stroke'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { clearPainting, paintStroke } from './painting-actions'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/features/documents/browser-plan-inputs', () => ({
  planInputCache: { addStroke: vi.fn().mockResolvedValue(undefined) },
}))

const BLUR = createSharpStep('blur', { sigma: 1 })
const LAYER_ID = baseLayer('any').id
const STROKE: Stroke = {
  id: '00000000-0000-4000-8000-000000000001',
  tool: 'eraser',
  brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [[1, 1, 1]],
  clip: [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ],
}

describe('painting actions', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockClear()
  })

  it('saves a stroke on an image layer as one change at once, and adds it to the painting the browser plans from', () => {
    loadDocumentIntoEditor(documentView([BLUR]))

    void paintStroke(DOCUMENT_ID, LAYER_ID, STROKE)

    expect(planInputCache.addStroke).toHaveBeenCalledWith(undefined, STROKE)
    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'add-stroke',
      stepId: LAYER_ID,
      stroke: STROKE,
    })
  })

  it('answers whether the server kept the stroke', async () => {
    const view = documentView([BLUR])
    loadDocumentIntoEditor(view)
    vi.mocked(applyEdit).mockImplementationOnce(async () => {
      const [, ...rest] = view.pipeline.steps
      const base = baseLayer(view.source.id)
      loadDocumentIntoEditor({
        ...view,
        revision: 1,
        pipeline: {
          ...view.pipeline,
          steps: [
            { ...base, painting: { head: STROKE.id, count: 1 } },
            ...rest,
          ],
        },
      })
    })
    expect(await paintStroke(DOCUMENT_ID, LAYER_ID, STROKE)).toBe(true)

    resetStores()
    loadDocumentIntoEditor(documentView([BLUR]))
    expect(await paintStroke(DOCUMENT_ID, LAYER_ID, STROKE)).toBe(false)
  })

  it('paints nothing on a step that is not an image layer, or is gone', () => {
    loadDocumentIntoEditor(documentView([BLUR]))

    paintStroke(DOCUMENT_ID, BLUR.id, STROKE)
    paintStroke(DOCUMENT_ID, 'gone', STROKE)

    expect(applyEdit).not.toHaveBeenCalled()
  })

  it('clears a painted layer as one change, and does nothing to a layer with no painting', () => {
    const view = documentView()
    const painted = {
      ...view,
      pipeline: {
        ...view.pipeline,
        steps: [
          {
            ...baseLayer(view.source.id),
            painting: { head: STROKE.id, count: 1 },
          },
        ],
      },
    }
    loadDocumentIntoEditor(view)
    clearPainting(DOCUMENT_ID, LAYER_ID)
    expect(applyEdit).not.toHaveBeenCalled()

    loadDocumentIntoEditor(painted)
    clearPainting(DOCUMENT_ID, LAYER_ID)
    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'clear-painting',
      stepId: LAYER_ID,
    })
  })
})
