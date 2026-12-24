import { fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { usePaintedAreaStore } from '@/store/painted-area-store'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { ObjectRemovalOverlay } from './object-removal-overlay'
import { renderWithQuery } from '@/test/render-with-query'

const VIEW = documentView()
const FIRST = VIEW.pipeline.steps[0]
if (FIRST === undefined || !isPixelLayer(FIRST))
  throw new Error('The fixture has no pixel layer.')
const LAYER = FIRST
const CANVAS = { width: 10, height: 10 }

function renderOverlay(): HTMLElement {
  renderWithQuery(
    <OverlayContext value={{ size: CANVAS, scale: 10 }}>
      <ObjectRemovalOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />
    </OverlayContext>,
  )
  const surface = screen.getByRole('application', {
    name: 'Paint what to remove',
  })
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 200, width: 100, height: 100 }),
  )
  return surface
}

function pointer(
  surface: HTMLElement,
  type: 'pointerDown' | 'pointerMove' | 'pointerUp',
  x: number,
  y: number,
): void {
  fireEvent[type](surface, {
    clientX: x,
    clientY: y,
    pointerId: 1,
    button: 0,
    pointerType: 'mouse',
    isPrimary: true,
  })
}

function painted() {
  return usePaintedAreaStore.getState().areas[DOCUMENT_ID]
}

beforeEach(() => {
  resetStores()
  loadDocumentIntoEditor(VIEW)
  usePaintedAreaStore.getState().setBrushSize(4)
})

describe('Object removal on the canvas (AI tools decision 18)', () => {
  it("paints a stroke with the brush where it is dragged, in the layer's coordinates", () => {
    const surface = renderOverlay()
    pointer(surface, 'pointerDown', 125, 235)
    pointer(surface, 'pointerMove', 145, 235)
    pointer(surface, 'pointerUp', 145, 235)
    pointer(surface, 'pointerMove', 165, 255)
    expect(painted()).toEqual({
      layerId: LAYER.id,
      strokes: [
        {
          radius: 2,
          points: [
            { x: 2.5, y: 3.5 },
            { x: 4.5, y: 3.5 },
          ],
        },
      ],
    })
  })

  it('starts a new stroke at each press', () => {
    const surface = renderOverlay()
    pointer(surface, 'pointerDown', 125, 235)
    pointer(surface, 'pointerUp', 125, 235)
    pointer(surface, 'pointerDown', 155, 255)
    pointer(surface, 'pointerUp', 155, 255)
    expect(painted()?.strokes).toHaveLength(2)
  })

  it('takes only the main button', () => {
    const surface = renderOverlay()
    fireEvent.pointerDown(surface, {
      clientX: 125,
      clientY: 235,
      pointerId: 1,
      button: 2,
      isPrimary: true,
    })
    expect(painted()).toBeUndefined()
  })

  it('tints what is painted over the picture', () => {
    const surface = renderOverlay()
    expect(surface.querySelector('[data-slot="painted-area-tint"]')).toBeNull()
    pointer(surface, 'pointerDown', 125, 235)
    expect(
      surface.querySelector('[data-slot="painted-area-tint"]'),
    ).not.toBeNull()
  })

  it('shows a ring the size of the brush under the pointer', () => {
    const surface = renderOverlay()
    pointer(surface, 'pointerMove', 125, 235)
    const ring = surface.querySelector('[data-slot="brush-cursor"]')
    expect(ring?.getAttribute('transform')).toBe('translate(2.5 3.5)')
    expect(ring?.querySelector('circle')?.getAttribute('r')).toBe('2')
  })
})
