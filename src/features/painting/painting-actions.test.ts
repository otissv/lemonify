import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { readDrawingPart } from '@/features/documents/drawing-queries'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Stroke } from '@/features/painting/stroke'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import type { Selection } from './selection'
import {
  clearPainting,
  editSelection,
  paintStroke,
  setSelection,
} from './painting-actions'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/features/documents/documents-client', () => ({
  getDrawing: vi.fn(),
  getDrawingPart: vi.fn(),
}))

const client = createQueryClient()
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

  it('saves a stroke on a pixel layer as one change at once, and adds it to what the canvas draws from', async () => {
    loadDocumentIntoEditor(documentView([BLUR]))

    void paintStroke(client, DOCUMENT_ID, LAYER_ID, STROKE)

    const painting = await readDrawingPart(client, {
      kind: 'painting',
      head: STROKE.id,
    })
    expect(painting).toHaveLength(1)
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
    expect(await paintStroke(client, DOCUMENT_ID, LAYER_ID, STROKE)).toBe(true)

    resetStores()
    loadDocumentIntoEditor(documentView([BLUR]))
    expect(await paintStroke(client, DOCUMENT_ID, LAYER_ID, STROKE)).toBe(false)
  })

  it('paints nothing on a step that is not a pixel layer, or is gone', () => {
    loadDocumentIntoEditor(documentView([BLUR]))

    paintStroke(client, DOCUMENT_ID, BLUR.id, STROKE)
    paintStroke(client, DOCUMENT_ID, 'gone', STROKE)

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

function loadSelected(): void {
  const view = documentView([BLUR])
  const [base, ...rest] = view.pipeline.steps
  if (base === undefined || !isPixelLayer(base))
    throw new Error('No base layer.')
  loadDocumentIntoEditor({
    ...view,
    pipeline: {
      ...view.pipeline,
      steps: [{ ...base, selection: SELECTION }, ...rest],
    },
  })
}

describe('painting under a selection (painting decisions 36, 37 and 41)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockClear()
  })

  it("saves a stroke with a copy of the layer's selection, and one with none when nothing is selected", () => {
    loadSelected()
    void paintStroke(client, DOCUMENT_ID, LAYER_ID, STROKE)
    expect(applyEdit).toHaveBeenLastCalledWith(DOCUMENT_ID, {
      type: 'add-stroke',
      stepId: LAYER_ID,
      stroke: { ...STROKE, selection: SELECTION },
    })

    resetStores()
    loadDocumentIntoEditor(documentView([BLUR]))
    void paintStroke(client, DOCUMENT_ID, LAYER_ID, {
      ...STROKE,
      selection: SELECTION,
    })
    expect(applyEdit).toHaveBeenLastCalledWith(DOCUMENT_ID, {
      type: 'add-stroke',
      stepId: LAYER_ID,
      stroke: STROKE,
    })
  })

  it('edits the selection as one change, as the core makes the edit', () => {
    loadSelected()

    expect(editSelection(DOCUMENT_ID, LAYER_ID, { invert: true })).toBe('')

    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'set-selection',
      stepId: LAYER_ID,
      selection: { steps: [...SELECTION.steps, { op: 'invert' }] },
    })
  })

  it("answers why an edit cannot be made, in the core's words, and changes nothing", () => {
    loadDocumentIntoEditor(documentView([BLUR]))

    expect(editSelection(DOCUMENT_ID, LAYER_ID, { feather: 4 })).toBe(
      'Select an area first.',
    )
    expect(applyEdit).not.toHaveBeenCalled()
  })

  it('selects nothing as one change, and nothing at all when nothing is selected', () => {
    loadDocumentIntoEditor(documentView([BLUR]))
    setSelection(DOCUMENT_ID, LAYER_ID, null)
    expect(applyEdit).not.toHaveBeenCalled()

    loadSelected()
    setSelection(DOCUMENT_ID, LAYER_ID, null)
    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'set-selection',
      stepId: LAYER_ID,
      selection: null,
    })
  })
})
