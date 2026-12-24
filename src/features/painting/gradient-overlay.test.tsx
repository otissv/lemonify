import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import { canvasClip, layerFrame } from '@/features/painting/layer-space'
import type { Stroke } from '@/features/painting/stroke'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { GradientOverlay } from './gradient-overlay'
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

function renderGradient(): HTMLElement {
  renderWithQuery(
    <OverlayContext value={{ size: CANVAS, scale: 10 }}>
      <GradientOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />
    </OverlayContext>,
  )
  const surface = screen.getByRole('application', {
    name: 'Draw a gradient on the layer',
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

function saved(): Stroke[] {
  const strokes: Stroke[] = []
  for (const [, edit] of vi.mocked(applyEdit).mock.calls) {
    if (edit.type === 'add-stroke') strokes.push(edit.stroke)
  }
  return strokes
}

beforeEach(() => {
  resetStores()
  vi.mocked(applyEdit).mockClear()
  loadDocumentIntoEditor(VIEW)
})

describe('the gradient tool on the canvas (painting decision 34)', () => {
  it("saves one gradient stroke from where the drag starts to where it ends, with the tool's settings, cut to the canvas", async () => {
    useUiStore.getState().setGradient({
      type: 'radial',
      opacity: 70,
      stops: [
        { colour: '#ff0000', at: 0 },
        { colour: '#0000ff', at: 100 },
      ],
    })
    const surface = renderGradient()

    fireEvent.pointerDown(surface, pointer(120, 220))
    fireEvent.pointerMove(surface, pointer(170, 260))
    await act(async () => {
      fireEvent.pointerUp(surface, pointer(170, 260))
    })

    const [stroke] = saved()
    expect(stroke).toEqual({
      id: expect.any(String),
      tool: 'gradient',
      type: 'radial',
      from: [2, 2],
      to: [7, 6],
      stops: [
        { colour: '#ff0000', at: 0 },
        { colour: '#0000ff', at: 100 },
      ],
      opacity: 70,
      clip: CLIP,
    })
  })

  it('shows the line of the gradient while it is dragged', () => {
    const surface = renderGradient()

    fireEvent.pointerDown(surface, pointer(120, 220))
    fireEvent.pointerMove(surface, pointer(170, 260))

    expect(
      document.querySelector('[data-slot="gradient-preview"]'),
    ).not.toBeNull()
  })

  it('saves nothing and says why when the drag ends where it started', async () => {
    const surface = renderGradient()

    fireEvent.pointerDown(surface, pointer(120, 220))
    await act(async () => {
      fireEvent.pointerUp(surface, pointer(120, 220))
    })

    expect(saved()).toEqual([])
    expect(screen.getByRole('status')).toHaveTextContent(
      'Drag from where the gradient starts to where it ends.',
    )
  })

  it('drops the gradient being dragged on Escape', async () => {
    const surface = renderGradient()

    fireEvent.pointerDown(surface, pointer(120, 220))
    fireEvent.pointerMove(surface, pointer(170, 260))
    fireEvent.keyDown(window, { key: 'Escape' })
    await act(async () => {
      fireEvent.pointerUp(surface, pointer(170, 260))
    })

    expect(saved()).toEqual([])
    expect(document.querySelector('[data-slot="gradient-preview"]')).toBeNull()
  })
})
