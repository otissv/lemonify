import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import type { BucketStroke } from '@/features/painting/stroke'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { BucketOverlay } from './bucket-overlay'
import { bucketStroke } from './paint-bucket-client'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('./paint-bucket-client', () => ({
  bucketStroke: vi.fn(),
}))

const VIEW = documentView()
const LAYER = VIEW.pipeline.steps[0] ?? baseLayer('none')
const CANVAS = { width: 10, height: 10 }

const FOUND: BucketStroke = {
  id: '00000000-0000-4000-8000-000000000001',
  tool: 'bucket',
  colour: '#00ff00',
  opacity: 80,
  at: [2.5, 3.5],
  tolerance: 40,
  contiguous: false,
  area: { top: 0, rows: [[0, 10]] },
  clip: [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ],
}

function renderBucket(): HTMLElement {
  renderWithQuery(
    <OverlayContext value={{ size: CANVAS, scale: 10 }}>
      <BucketOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />
    </OverlayContext>,
  )
  const surface = screen.getByRole('application', {
    name: 'Fill an area of the layer',
  })
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 200, width: 100, height: 100 }),
  )
  return surface
}

function click(surface: HTMLElement, x: number, y: number): void {
  fireEvent.pointerDown(surface, {
    clientX: x,
    clientY: y,
    pointerId: 1,
    button: 0,
    pointerType: 'mouse',
    isPrimary: true,
  })
}

beforeEach(() => {
  resetStores()
  vi.mocked(applyEdit).mockClear()
  vi.mocked(bucketStroke).mockReset()
  loadDocumentIntoEditor(VIEW)
})

describe('the paint bucket on the canvas (painting decisions 35 and 40)', () => {
  it("asks the core for the area at the point clicked, in layer coordinates, with the tool's settings, then saves the stroke it gives", async () => {
    useUiStore.getState().setBucket({
      colour: '#00ff00',
      opacity: 80,
      tolerance: 40,
      contiguous: false,
    })
    vi.mocked(bucketStroke).mockResolvedValue(FOUND)
    const surface = renderBucket()

    await act(async () => {
      click(surface, 125, 235)
    })

    expect(bucketStroke).toHaveBeenCalledWith({
      documentId: DOCUMENT_ID,
      stepId: LAYER.id,
      request: {
        id: expect.any(String),
        colour: '#00ff00',
        opacity: 80,
        at: [2.5, 3.5],
        tolerance: 40,
        contiguous: false,
      },
    })
    const edits = vi.mocked(applyEdit).mock.calls.map(([, edit]) => edit)
    expect(edits).toEqual([
      { type: 'add-stroke', stepId: LAYER.id, stroke: FOUND },
    ])
  })

  it('says why when the core refuses the fill, and saves nothing', async () => {
    vi.mocked(bucketStroke).mockRejectedValue(
      new Error('The paint bucket was used off the canvas.'),
    )
    const surface = renderBucket()

    await act(async () => {
      click(surface, 125, 235)
    })

    expect(applyEdit).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent(
      'The paint bucket was used off the canvas.',
    )
  })

  it('takes one click at a time, so a second click while the area is found does nothing', async () => {
    let answer: (stroke: BucketStroke) => void = () => {}
    vi.mocked(bucketStroke).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      }),
    )
    const surface = renderBucket()

    click(surface, 125, 235)
    click(surface, 130, 240)
    await act(async () => {
      answer(FOUND)
    })

    expect(bucketStroke).toHaveBeenCalledTimes(1)
  })
})
