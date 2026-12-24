import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import { canvasClip, layerFrame } from '@/features/painting/layer-space'
import { shapeStroke } from '@/features/painting/shape-strokes'
import type { ShapeKind } from '@/features/painting/shapes'
import type { Stroke } from '@/features/painting/stroke'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { shapeStrokeOf } from './shape-drafts'
import { ShapeOverlay } from './shape-overlay'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const VIEW = documentView()
const LAYER = VIEW.pipeline.steps[0] ?? baseLayer('none')
const CANVAS = { width: 10, height: 10 }
const CLIP = canvasClip(
  CANVAS,
  layerFrame(CANVAS, CANVAS, DEFAULT_LAYER_SETTINGS),
)

let kind: ShapeKind = 'rectangle'

function renderShape(step = LAYER): HTMLElement {
  renderWithQuery(
    <OverlayContext value={{ size: CANVAS, scale: 10 }}>
      <ShapeOverlay
        documentId={DOCUMENT_ID}
        step={step}
        target={{ kind: 'layer', step: step }}
        kind={kind}
      />
    </OverlayContext>,
  )
  const surface = screen.getByRole('application', {
    name: 'Draw a shape on the layer',
  })
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 200, width: 100, height: 100 }),
  )
  return surface
}

function pointer(x: number, y: number): Record<string, unknown> {
  return {
    clientX: x,
    clientY: y,
    pointerId: 1,
    button: 0,
    buttons: 1,
    pointerType: 'mouse',
    isPrimary: true,
  }
}

/** The strokes saved through the editor, in order. */
function saved(): Stroke[] {
  const strokes: Stroke[] = []
  for (const [, edit] of vi.mocked(applyEdit).mock.calls) {
    if (edit.type === 'add-stroke') strokes.push(edit.stroke)
  }
  return strokes
}

function click(surface: HTMLElement, x: number, y: number): void {
  fireEvent.pointerDown(surface, pointer(x, y))
  fireEvent.pointerUp(surface, pointer(x, y))
}

beforeEach(() => {
  resetStores()
  vi.mocked(applyEdit).mockClear()
  loadDocumentIntoEditor(VIEW)
})

describe('a shape tool on the canvas (agent painting decisions 3 and 8)', () => {
  it("draws with its own tool's settings, not another shape tool's", async () => {
    useUiStore.getState().setShape('ellipse', { fill: true })
    kind = 'rectangle'
    const surface = renderShape()

    fireEvent.pointerDown(surface, pointer(120, 220))
    fireEvent.pointerMove(surface, pointer(170, 260))
    await act(async () => {
      fireEvent.pointerUp(surface, pointer(170, 260))
    })

    expect(saved()[0]?.tool).toBe('paint')
  })

  it('fills a dragged rectangle with the same stroke the CLI saves for that shape', async () => {
    useUiStore.getState().setShape('rectangle', { fill: true })
    kind = 'rectangle'
    const surface = renderShape()

    fireEvent.pointerDown(surface, pointer(120, 220))
    fireEvent.pointerMove(surface, pointer(170, 260))
    await act(async () => {
      fireEvent.pointerUp(surface, pointer(170, 260))
    })

    const [stroke] = saved()
    const shape = { kind: 'rectangle', from: [2, 2], to: [7, 6] } as const
    expect(stroke).toEqual(
      shapeStroke(
        shapeStrokeOf(useUiStore.getState().shapes.rectangle, {
          ...shape,
          from: [2, 2],
          to: [7, 6],
        }),
        [CLIP[0], CLIP[1], CLIP[2], CLIP[3]] as Stroke['clip'],
        stroke?.id ?? '',
      ),
    )
    expect(stroke?.tool).toBe('fill')
  })

  it('draws the outline of a dragged ellipse with its brush', async () => {
    useUiStore.getState().setShape('ellipse', { fill: false })
    kind = 'ellipse'
    const surface = renderShape()

    fireEvent.pointerDown(surface, pointer(120, 220))
    fireEvent.pointerMove(surface, pointer(180, 260))
    await act(async () => {
      fireEvent.pointerUp(surface, pointer(180, 260))
    })

    expect(saved()).toHaveLength(1)
    expect(saved()[0]?.tool).toBe('paint')
  })

  it('shows the shape while it is dragged, and saves nothing until the pen lifts', () => {
    kind = 'line'
    const surface = renderShape()

    fireEvent.pointerDown(surface, pointer(120, 220))
    fireEvent.pointerMove(surface, pointer(170, 260))

    expect(document.querySelector('[data-slot="shape-preview"]')).not.toBeNull()
    expect(saved()).toHaveLength(0)
  })

  it('adds a polyline point at each click and saves it with Enter', async () => {
    useUiStore.getState().setShape('polyline', { closed: true, fill: true })
    kind = 'polyline'
    const surface = renderShape()

    click(surface, 110, 210)
    click(surface, 190, 210)
    click(surface, 150, 290)
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Enter' })
    })

    expect(saved()).toEqual([
      expect.objectContaining({
        tool: 'fill',
        outline: [
          [1, 1],
          [9, 1],
          [5, 9],
        ],
      }),
    ])
  })

  it('finishes a polyline with a double click too', async () => {
    useUiStore.getState().setShape('polyline', { closed: false })
    kind = 'polyline'
    const surface = renderShape()

    click(surface, 110, 210)
    click(surface, 190, 210)
    await act(async () => {
      fireEvent.doubleClick(surface, pointer(190, 210))
    })

    expect(saved()).toHaveLength(1)
    expect(saved()[0]).toMatchObject({
      tool: 'paint',
      points: [
        [1, 1, 1],
        [9, 1, 1],
      ],
    })
  })

  it('drops the shape being drawn with Escape', () => {
    kind = 'polyline'
    const surface = renderShape()

    click(surface, 110, 210)
    click(surface, 190, 210)
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(window, { key: 'Enter' })

    expect(saved()).toHaveLength(0)
    expect(document.querySelector('[data-slot="shape-preview"]')).toBeNull()
  })

  it('saves a curve at its fourth click', async () => {
    kind = 'curve'
    const surface = renderShape()

    click(surface, 110, 290)
    click(surface, 110, 210)
    click(surface, 190, 210)
    await act(async () => {
      click(surface, 190, 290)
    })

    expect(saved()).toHaveLength(1)
    expect(saved()[0]?.tool).toBe('paint')
  })

  it('says why nothing was drawn when a drag spans no area', async () => {
    kind = 'rectangle'
    const surface = renderShape()

    fireEvent.pointerDown(surface, pointer(120, 220))
    await act(async () => {
      fireEvent.pointerUp(surface, pointer(120, 220))
    })

    expect(saved()).toHaveLength(0)
    expect(screen.getByRole('status')).toHaveTextContent(
      'Drag to give the shape a size.',
    )
  })

  it('draws nothing on a step that is not a pixel layer', () => {
    renderWithQuery(
      <OverlayContext value={{ size: CANVAS, scale: 10 }}>
        <ShapeOverlay
          documentId={DOCUMENT_ID}
          step={createSharpStep('blur')}
          target={{ kind: 'layer', step: createSharpStep('blur') }}
          kind="rectangle"
        />
      </OverlayContext>,
    )

    expect(screen.queryByRole('application')).toBeNull()
  })
})
