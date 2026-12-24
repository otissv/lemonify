import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { LayerTarget } from '@/features/layer-tools/layer-target'
import { REVEAL_ALL } from '@/features/masks/mask'
import { OverlayContext } from '@/features/overlay/overlay-context'
import { GradientOverlay } from '@/features/painting/gradient-overlay'
import { BrushOverlay, EraserOverlay } from '@/features/painting/paint-overlay'
import { SHAPE_KIND_OVERLAYS } from '@/features/painting/shape-overlay'
import { createMaskLayerStep } from '@/features/pipeline/pipeline'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const MASK_LAYER = createMaskLayerStep(REVEAL_ALL)
const TARGET: LayerTarget = { kind: 'mask', of: 'mask', step: MASK_LAYER }

function show(overlay: React.ReactNode): void {
  renderWithQuery(
    <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
      {overlay}
    </OverlayContext>,
  )
}

function surfaceNamed(name: string): HTMLElement {
  const surface = screen.getByRole('application', { name })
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

function drag(
  surface: HTMLElement,
  from: [number, number],
  to: [number, number],
): void {
  fireEvent.pointerDown(surface, pointer(...from))
  fireEvent.pointerMove(surface, pointer(...to))
  fireEvent.pointerUp(surface, pointer(...to))
}

function sentChanges(): unknown[] {
  return vi.mocked(applyEdit).mock.calls.map(([, change]) => change)
}

function addedPart(): unknown {
  const change = sentChanges().at(-1)
  if (typeof change !== 'object' || change === null || !('mask' in change))
    return undefined
  const { mask } = change as { mask: { steps: unknown[] } }
  return mask.steps.at(-1)
}

beforeEach(() => {
  resetStores()
  vi.mocked(applyEdit).mockClear()
  loadDocumentIntoEditor(documentView([MASK_LAYER]))
})

describe('the brush and eraser on a mask (masks decisions 6 and 10)', () => {
  it('paints the foreground grey as one stroke on the mask when the pen lifts', async () => {
    show(
      <BrushOverlay
        documentId={DOCUMENT_ID}
        step={MASK_LAYER}
        target={TARGET}
      />,
    )
    const surface = surfaceNamed('Paint on the mask')

    await act(async () => {
      drag(surface, [110, 210], [180, 260])
    })

    expect(sentChanges()).toEqual([
      {
        type: 'add-mask-stroke',
        stepId: MASK_LAYER.id,
        stroke: expect.objectContaining({ tool: 'paint', colour: '#000000' }),
      },
    ])
  })

  it('paints the background grey with the eraser, and the swapped greys after X', async () => {
    show(
      <EraserOverlay
        documentId={DOCUMENT_ID}
        step={MASK_LAYER}
        target={TARGET}
      />,
    )
    const surface = surfaceNamed('Erase on the mask')

    await act(async () => {
      drag(surface, [110, 210], [180, 260])
    })
    act(() => {
      useUiStore.getState().swapMaskColours()
    })
    await act(async () => {
      drag(surface, [110, 210], [180, 260])
    })

    expect(sentChanges()).toEqual([
      expect.objectContaining({
        stroke: expect.objectContaining({ colour: '#ffffff' }),
      }),
      expect.objectContaining({
        stroke: expect.objectContaining({ colour: '#000000' }),
      }),
    ])
  })

  it('paints from the keyboard: the arrow keys move the point, and holding Space paints as it moves', async () => {
    show(
      <BrushOverlay
        documentId={DOCUMENT_ID}
        step={MASK_LAYER}
        target={TARGET}
      />,
    )
    const surface = surfaceNamed('Paint on the mask')

    fireEvent.keyDown(surface, { key: ' ' })
    fireEvent.keyDown(surface, { key: 'ArrowRight', shiftKey: true })
    await act(async () => {
      fireEvent.keyUp(surface, { key: ' ' })
    })

    expect(sentChanges()).toEqual([
      expect.objectContaining({
        type: 'add-mask-stroke',
        stroke: expect.objectContaining({
          points: [
            [5, 5, 1],
            [10, 5, 1],
          ],
        }),
      }),
    ])
  })

  it('drops the stroke being drawn on Escape, saving nothing', () => {
    show(
      <BrushOverlay
        documentId={DOCUMENT_ID}
        step={MASK_LAYER}
        target={TARGET}
      />,
    )
    const surface = surfaceNamed('Paint on the mask')

    fireEvent.pointerDown(surface, pointer(110, 210))
    fireEvent.pointerMove(surface, pointer(150, 250))
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerUp(surface, pointer(150, 250))

    expect(applyEdit).not.toHaveBeenCalled()
  })
})

describe('shapes and gradients drawn on a mask (masks decision 18)', () => {
  it('adds a dragged rectangle to the mask list as soon as the drag ends, joined as the settings say (masks decision 23)', () => {
    useUiStore.getState().setMaskPart({ mode: 'subtract', strength: 40 })
    const Rectangle = SHAPE_KIND_OVERLAYS.rectangle
    show(
      <Rectangle documentId={DOCUMENT_ID} step={MASK_LAYER} target={TARGET} />,
    )

    drag(surfaceNamed('Draw a rectangle on the mask'), [120, 220], [160, 260])

    expect(sentChanges()).toHaveLength(1)
    expect(addedPart()).toEqual({
      op: 'shape',
      mode: 'subtract',
      strength: 40,
      shape: { kind: 'rectangle', from: [2, 2], to: [6, 6] },
    })
  })

  it('moves the rectangle it added by changing that part of the mask, not adding another', () => {
    const Rectangle = SHAPE_KIND_OVERLAYS.rectangle
    show(
      <Rectangle documentId={DOCUMENT_ID} step={MASK_LAYER} target={TARGET} />,
    )
    drag(surfaceNamed('Draw a rectangle on the mask'), [120, 220], [160, 260])
    const added = addedPart()
    act(() => {
      loadDocumentIntoEditor(
        documentView([
          {
            ...MASK_LAYER,
            mask: { ...REVEAL_ALL, steps: [...REVEAL_ALL.steps, added] },
          } as typeof MASK_LAYER,
        ]),
      )
    })

    fireEvent.keyDown(
      screen.getByRole('button', { name: 'Move mask rectangle' }),
      {
        key: 'ArrowRight',
      },
    )

    const moved = sentChanges().at(-1) as { mask: { steps: unknown[] } }
    expect(moved.mask.steps).toHaveLength(REVEAL_ALL.steps.length + 1)
    expect(moved.mask.steps.at(-1)).toMatchObject({
      shape: { kind: 'rectangle', from: [3, 2], to: [7, 6] },
    })
  })

  it('stops editing the box on Escape, keeping the part, and adds one in the middle from the keyboard', () => {
    const Ellipse = SHAPE_KIND_OVERLAYS.ellipse
    show(<Ellipse documentId={DOCUMENT_ID} step={MASK_LAYER} target={TARGET} />)
    const surface = surfaceNamed('Draw an ellipse on the mask')

    drag(surface, [120, 220], [160, 260])
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(sentChanges()).toHaveLength(1)
    expect(
      screen.queryByRole('button', { name: 'Move mask ellipse' }),
    ).toBeNull()

    fireEvent.keyDown(surface, { key: 'Enter' })
    expect(sentChanges()).toHaveLength(2)
    expect(addedPart()).toMatchObject({
      op: 'shape',
      shape: { kind: 'ellipse', centre: [5, 5], radii: [2.5, 2.5] },
    })
  })

  it('leaves the picture outside the box undimmed, so the mask shows as it is drawn', () => {
    const Rectangle = SHAPE_KIND_OVERLAYS.rectangle
    show(
      <Rectangle documentId={DOCUMENT_ID} step={MASK_LAYER} target={TARGET} />,
    )
    drag(surfaceNamed('Draw a rectangle on the mask'), [120, 220], [160, 260])

    expect(document.querySelector('[data-slot="overlay-box-shade"]')).toBeNull()
    expect(
      document.querySelector('[data-slot="overlay-box-outline"]'),
    ).not.toBeNull()
  })

  it('closes a polygon clicked corner by corner, or placed with the arrow keys and Space', () => {
    const Polygon = SHAPE_KIND_OVERLAYS.polyline
    show(<Polygon documentId={DOCUMENT_ID} step={MASK_LAYER} target={TARGET} />)
    const surface = surfaceNamed('Draw a polygon on the mask')

    for (const [x, y] of [
      [100, 200],
      [200, 200],
      [150, 280],
    ] as const)
      fireEvent.pointerDown(surface, { ...pointer(x, y), detail: 1 })
    fireEvent.keyDown(surface, { key: 'Enter' })
    expect(addedPart()).toMatchObject({
      shape: {
        kind: 'lasso',
        points: [
          [0, 0],
          [10, 0],
          [5, 8],
        ],
      },
    })

    fireEvent.keyDown(surface, { key: ' ' })
    fireEvent.keyDown(surface, { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(surface, { key: ' ' })
    fireEvent.keyDown(surface, { key: 'ArrowDown', shiftKey: true })
    fireEvent.keyDown(surface, { key: ' ' })
    fireEvent.keyDown(surface, { key: 'Enter' })
    expect(addedPart()).toMatchObject({
      shape: {
        kind: 'lasso',
        points: [
          [5, 5],
          [10, 5],
          [10, 10],
        ],
      },
    })
  })

  it('adds a dragged gradient, or one set from the keyboard, of the kind the settings say', () => {
    useUiStore.getState().setGradient({ type: 'radial' })
    show(
      <GradientOverlay
        documentId={DOCUMENT_ID}
        step={MASK_LAYER}
        target={TARGET}
      />,
    )
    const surface = surfaceNamed('Draw a gradient on the mask')

    drag(surface, [100, 250], [200, 250])
    expect(addedPart()).toEqual({
      op: 'gradient',
      mode: 'add',
      strength: 100,
      gradient: { type: 'radial', from: [0, 5], to: [10, 5] },
    })

    fireEvent.keyDown(surface, { key: ' ' })
    fireEvent.keyDown(surface, { key: 'ArrowLeft', shiftKey: true })
    fireEvent.keyDown(surface, { key: ' ' })
    expect(addedPart()).toMatchObject({
      gradient: { from: [5, 5], to: [0, 5] },
    })
  })
})
