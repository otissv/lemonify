import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { editSelection, setSelection } from './painting-actions'
import { wandArea } from '@/features/painting/paint-bucket-client'
import {
  LassoOverlay,
  PolygonLassoOverlay,
  RectangleSelectOverlay,
  WandOverlay,
} from './selection-overlays'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('./painting-actions', () => ({
  editSelection: vi.fn().mockReturnValue(''),
  setSelection: vi.fn(),
}))

vi.mock('@/features/painting/paint-bucket-client', () => ({
  wandArea: vi.fn(),
}))

const VIEW = documentView()
const LAYER = VIEW.pipeline.steps[0] ?? baseLayer('none')
const CANVAS = { width: 10, height: 10 }
const POINTER = {
  pointerId: 1,
  button: 0,
  pointerType: 'mouse',
  isPrimary: true,
}

function surfaceOf(name: string): HTMLElement {
  const surface = screen.getByRole('application', { name })
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 200, width: 100, height: 100 }),
  )
  return surface
}

function renderIn(overlay: React.ReactNode): void {
  renderWithQuery(
    <OverlayContext value={{ size: CANVAS, scale: 10 }}>
      {overlay}
    </OverlayContext>,
  )
}

beforeEach(() => {
  resetStores()
  vi.mocked(editSelection).mockClear()
  vi.mocked(setSelection).mockClear()
  vi.mocked(wandArea).mockReset()
  loadDocumentIntoEditor(VIEW)
})

describe('the selection tools on the canvas (painting decisions 37, 38 and 41)', () => {
  it('selects the rectangle dragged, as a new selection, or adds it with Shift held', () => {
    renderIn(
      <RectangleSelectOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />,
    )
    const surface = surfaceOf('Select a rectangle of the layer')

    fireEvent.pointerDown(surface, { ...POINTER, clientX: 120, clientY: 220 })
    fireEvent.pointerMove(surface, { ...POINTER, clientX: 160, clientY: 250 })
    fireEvent.pointerUp(surface, {
      ...POINTER,
      clientX: 160,
      clientY: 250,
      shiftKey: true,
    })

    expect(editSelection).toHaveBeenCalledWith(DOCUMENT_ID, LAYER.id, {
      shape: {
        mode: 'add',
        shape: expect.objectContaining({ kind: 'rectangle' }),
        strength: 100,
      },
    })
  })

  it('joins the shape at the strength the options set (masks decision 19)', () => {
    useUiStore.getState().setSelect({ strength: 35 })
    renderIn(
      <RectangleSelectOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />,
    )
    const surface = surfaceOf('Select a rectangle of the layer')

    fireEvent.pointerDown(surface, { ...POINTER, clientX: 120, clientY: 220 })
    fireEvent.pointerUp(surface, { ...POINTER, clientX: 160, clientY: 250 })

    expect(editSelection).toHaveBeenCalledWith(DOCUMENT_ID, LAYER.id, {
      shape: expect.objectContaining({ strength: 35 }),
    })
  })

  it('selects nothing on a click with a new selection, as Photoshop does', () => {
    renderIn(
      <RectangleSelectOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />,
    )
    const surface = surfaceOf('Select a rectangle of the layer')

    fireEvent.pointerDown(surface, { ...POINTER, clientX: 120, clientY: 220 })
    fireEvent.pointerUp(surface, { ...POINTER, clientX: 120, clientY: 220 })

    expect(setSelection).toHaveBeenCalledWith(DOCUMENT_ID, LAYER.id, null)
    expect(editSelection).not.toHaveBeenCalled()
  })

  it('selects inside the path a lasso draws, joined as the options say', () => {
    useUiStore.getState().setSelect({ mode: 'subtract' })
    renderIn(
      <LassoOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />,
    )
    const surface = surfaceOf('Select around a part of the layer')

    fireEvent.pointerDown(surface, { ...POINTER, clientX: 110, clientY: 210 })
    fireEvent.pointerMove(surface, { ...POINTER, clientX: 180, clientY: 210 })
    fireEvent.pointerMove(surface, { ...POINTER, clientX: 150, clientY: 280 })
    fireEvent.pointerUp(surface, { ...POINTER, clientX: 150, clientY: 280 })

    expect(editSelection).toHaveBeenCalledWith(DOCUMENT_ID, LAYER.id, {
      shape: {
        mode: 'subtract',
        shape: expect.objectContaining({ kind: 'lasso' }),
        strength: 100,
      },
    })
  })

  it('selects the polygon clicked corner by corner once it is closed with Enter, and drops it with Escape', () => {
    renderIn(
      <PolygonLassoOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />,
    )
    const surface = surfaceOf('Select a polygon of the layer')

    for (const [x, y] of [
      [110, 210],
      [180, 210],
      [150, 280],
    ]) {
      fireEvent.pointerDown(surface, { ...POINTER, clientX: x, clientY: y })
    }
    fireEvent.keyDown(window, { key: 'Enter' })

    expect(editSelection).toHaveBeenCalledWith(DOCUMENT_ID, LAYER.id, {
      shape: {
        mode: 'new',
        shape: {
          kind: 'lasso',
          points: [expect.any(Array), expect.any(Array), expect.any(Array)],
        },
        strength: 100,
      },
    })

    vi.mocked(editSelection).mockClear()
    fireEvent.pointerDown(surface, { ...POINTER, clientX: 110, clientY: 210 })
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(editSelection).not.toHaveBeenCalled()
  })

  it('selects the area the core finds around a click with the magic wand', async () => {
    const area = { top: 0, rows: [[0, 10]] }
    vi.mocked(wandArea).mockResolvedValue(area)
    renderIn(
      <WandOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />,
    )
    const surface = surfaceOf('Select an area of similar colour')

    await act(async () => {
      fireEvent.pointerDown(surface, { ...POINTER, clientX: 125, clientY: 235 })
    })

    expect(wandArea).toHaveBeenCalledWith({
      documentId: DOCUMENT_ID,
      stepId: LAYER.id,
      request: { at: [2.5, 3.5], tolerance: 32, contiguous: true },
    })
    expect(editSelection).toHaveBeenCalledWith(DOCUMENT_ID, LAYER.id, {
      shape: { mode: 'new', shape: { kind: 'area', area }, strength: 100 },
    })
  })

  it('says why the magic wand found nothing', async () => {
    vi.mocked(wandArea).mockRejectedValue(
      new Error('The magic wand was used off the canvas.'),
    )
    renderIn(
      <WandOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />,
    )
    const surface = surfaceOf('Select an area of similar colour')

    await act(async () => {
      fireEvent.pointerDown(surface, { ...POINTER, clientX: 125, clientY: 235 })
    })

    expect(screen.getByRole('status').textContent).toBe(
      'The magic wand was used off the canvas.',
    )
  })
})
