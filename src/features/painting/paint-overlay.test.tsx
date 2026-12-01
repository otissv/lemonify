import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { BrushOverlay, EraserOverlay, SmudgeOverlay } from './paint-overlay'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const VIEW = documentView()
const LAYER = VIEW.pipeline.steps[0] ?? baseLayer('none')

function renderOverlay(step: PipelineStep = LAYER): HTMLElement {
  render(
    <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
      <BrushOverlay documentId={DOCUMENT_ID} step={step} />
    </OverlayContext>,
  )
  return surfaceNamed('Paint on the layer')
}

function renderEraser(): HTMLElement {
  render(
    <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
      <EraserOverlay documentId={DOCUMENT_ID} step={LAYER} />
    </OverlayContext>,
  )
  return surfaceNamed('Erase on the layer')
}

function renderSmudge(): HTMLElement {
  render(
    <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
      <SmudgeOverlay documentId={DOCUMENT_ID} step={LAYER} />
    </OverlayContext>,
  )
  return surfaceNamed('Smudge on the layer')
}

function surfaceNamed(name: string): HTMLElement {
  const surface = screen.getByRole('application', { name })
  vi.spyOn(surface, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x: 100, y: 200, width: 100, height: 100 }),
  )
  return surface
}

function pointer(
  x: number,
  y: number,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    clientX: x,
    clientY: y,
    pointerId: 1,
    button: 0,
    buttons: 1,
    pointerType: 'mouse',
    isPrimary: true,
    ...extra,
  }
}

function sentStroke(): unknown {
  const call = vi.mocked(applyEdit).mock.calls.at(-1)
  return call?.[1]
}

describe('the brush and eraser on the canvas', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockClear()
    Element.prototype.setPointerCapture = vi.fn()
    Element.prototype.releasePointerCapture = vi.fn()
    loadDocumentIntoEditor(VIEW)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("saves one stroke when the pen lifts, in the layer's coordinates, with the brush as it is", () => {
    useUiStore.getState().setBrush({ colour: '#ff0000', size: 3 })
    const surface = renderOverlay()

    fireEvent.pointerDown(surface, pointer(110, 220))
    fireEvent.pointerMove(surface, pointer(150, 220))
    fireEvent.pointerMove(surface, pointer(190, 260))
    expect(applyEdit).not.toHaveBeenCalled()
    fireEvent.pointerUp(surface, pointer(190, 260))

    expect(applyEdit).toHaveBeenCalledTimes(1)
    expect(sentStroke()).toMatchObject({
      type: 'add-stroke',
      stepId: LAYER.id,
      stroke: {
        tool: 'paint',
        colour: '#ff0000',
        brush: { size: 3 },
        points: [
          [1, 2, 1],
          [5, 2, 1],
          [9, 6, 1],
        ],
        clip: [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ],
      },
    })
  })

  it('narrows the stroke where a pen presses lightly', () => {
    const surface = renderOverlay()

    fireEvent.pointerDown(
      surface,
      pointer(110, 220, { pointerType: 'pen', pressure: 0.25 }),
    )
    fireEvent.pointerUp(
      surface,
      pointer(110, 220, { pointerType: 'pen', pressure: 0.25 }),
    )

    expect(sentStroke()).toMatchObject({ stroke: { points: [[1, 2, 0.25]] } })
  })

  it('drops the stroke when Escape is pressed before the pen lifts', () => {
    const surface = renderOverlay()

    fireEvent.pointerDown(surface, pointer(110, 220))
    fireEvent.pointerMove(surface, pointer(150, 220))
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.pointerUp(surface, pointer(150, 220))

    expect(applyEdit).not.toHaveBeenCalled()
  })

  it('takes a stroke the server did not keep off the canvas', async () => {
    const surface = renderOverlay()

    fireEvent.pointerDown(surface, pointer(110, 220))
    fireEvent.pointerMove(surface, pointer(150, 220))
    expect(surface.querySelectorAll('path')).toHaveLength(1)
    await act(async () => {
      fireEvent.pointerUp(surface, pointer(150, 220))
    })

    expect(surface.querySelectorAll('path')).toHaveLength(0)
  })

  it("shows the eraser's stroke as a checkerboard while it is drawn, not as a colour", () => {
    const surface = renderEraser()

    fireEvent.pointerDown(surface, pointer(110, 220))
    fireEvent.pointerMove(surface, pointer(150, 220))

    const drawn = surface.querySelector('path[data-tool="eraser"]')
    const pattern = surface.querySelector('pattern')
    expect(pattern).not.toBeNull()
    expect(drawn?.getAttribute('stroke')).toBe(`url(#${pattern?.id})`)
  })

  it("erases with the eraser's own settings, not the brush's", () => {
    useUiStore.getState().setBrush({ size: 3, hardness: 10 })
    useUiStore.getState().setEraser({ size: 7, hardness: 90 })
    const surface = renderEraser()

    fireEvent.pointerDown(surface, pointer(110, 220))
    fireEvent.pointerUp(surface, pointer(110, 220))

    const sent = sentStroke()
    expect(sent).toMatchObject({
      stroke: { tool: 'eraser', brush: { size: 7, hardness: 90 } },
    })
    expect(sent).not.toHaveProperty('stroke.colour')
  })

  it("smudges with the smudge's own settings", () => {
    useUiStore.getState().setSmudge({ size: 9, strength: 77 })
    const surface = renderSmudge()

    fireEvent.pointerDown(surface, pointer(110, 220))
    fireEvent.pointerMove(surface, pointer(150, 220))
    expect(surface.querySelector('path[data-tool="smudge"]')).not.toBeNull()
    fireEvent.pointerUp(surface, pointer(150, 220))

    expect(sentStroke()).toMatchObject({
      stroke: { tool: 'smudge', strength: 77, brush: { size: 9 } },
    })
  })

  it('draws nothing on a step that is not an image layer', () => {
    render(
      <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
        <BrushOverlay documentId={DOCUMENT_ID} step={createSharpStep('blur')} />
      </OverlayContext>,
    )

    expect(
      screen.queryByRole('application', { name: 'Paint on the layer' }),
    ).not.toBeInTheDocument()
  })
})
