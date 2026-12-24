import { act, fireEvent, screen } from '@testing-library/react'
import { Profiler } from 'react'
import type { RenderResult } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { OverlayContext } from '@/features/overlay/overlay-context'
import { savedStroke } from '@/features/painting/stroke-digest'
import type { Stroke } from '@/features/painting/stroke'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { PIXEL_LAYER_VERSION } from '@/features/render-engine/versions/layer-versions'
import { PAINT_VERSION } from '@/features/render-engine/versions/stroke-versions'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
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
import { brushStroke } from '@/test/strokes'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const VIEW = documentView()
const LAYER = VIEW.pipeline.steps[0] ?? baseLayer('none')

function renderOverlay(step: PipelineStep = LAYER): HTMLElement {
  renderWithQuery(
    <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
      <BrushOverlay
        documentId={DOCUMENT_ID}
        step={step}
        target={{ kind: 'layer', step: step }}
      />
    </OverlayContext>,
  )
  return surfaceNamed('Paint on the layer')
}

/** The brush on the canvas, with every time React draws it counted by `drawn`. */
function renderCounted(drawn: () => void): HTMLElement {
  renderWithQuery(
    <Profiler id="overlay" onRender={drawn}>
      <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
        <BrushOverlay
          documentId={DOCUMENT_ID}
          step={LAYER}
          target={{ kind: 'layer', step: LAYER }}
        />
      </OverlayContext>
    </Profiler>,
  )
  return surfaceNamed('Paint on the layer')
}

function brushRing(): SVGGElement {
  const ring = document.querySelector<SVGGElement>('[data-slot="brush-cursor"]')
  if (ring === null) throw new Error('No brush ring.')
  return ring
}

function renderEraser(): HTMLElement {
  renderWithQuery(
    <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
      <EraserOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />
    </OverlayContext>,
  )
  return surfaceNamed('Erase on the layer')
}

function renderSmudge(): HTMLElement {
  renderWithQuery(
    <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
      <SmudgeOverlay
        documentId={DOCUMENT_ID}
        step={LAYER}
        target={{ kind: 'layer', step: LAYER }}
      />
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

function liveStrokes() {
  return useBrowserPictureStore.getState().liveStrokes[DOCUMENT_ID] ?? []
}

/** Has the browser engine draw the canvas, with a plan that draws the layer, with the strokes given saved on it. */
function drawWithEngine(saved: ReadonlyArray<Stroke> = []): void {
  vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.WebGpu)
  const painting: PaintStroke[] = saved.map((stroke) => ({
    stroke,
    digest: stroke.id,
  }))
  act(() => {
    useBrowserPictureStore.getState().setBrowserPlan(DOCUMENT_ID, {
      plan: {
        start: { kind: BrowserStartKind.Canvas, canvas: canvasOfSize(10, 10) },
        steps: [
          {
            stepId: LAYER.id,
            step: {
              kind: 'layer',
              ...DEFAULT_LAYER_SETTINGS,
              path: '/image',
              painting,
            },
            version: PIXEL_LAYER_VERSION,
            strokes: painting.map(() => PAINT_VERSION),
          },
        ],
        pending: [],
        standIns: [],
        waitingLayerIds: [],
        depthSteps: [],
        skipped: [],
      },
      pendingStepIds: [],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [],
    })
  })
}

function sentStroke(): unknown {
  const call = vi.mocked(applyEdit).mock.calls.at(-1)
  return call?.[1]
}

describe('the brush and eraser on the canvas', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockReset().mockResolvedValue(undefined)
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

  it('shows a ring the size of the brush where the pointer is, and none before it comes or once it leaves', () => {
    const { width, height } = VIEW.pipeline.canvas
    const surface = renderOverlay()
    expect(brushRing()).toHaveClass('hidden')

    fireEvent.pointerMove(surface, pointer(150, 220))
    expect(brushRing()).not.toHaveClass('hidden')
    expect(brushRing()).toHaveAttribute(
      'transform',
      `translate(${0.5 * width} ${0.2 * height})`,
    )

    fireEvent.pointerLeave(surface)
    expect(brushRing()).toHaveClass('hidden')
  })

  it('grows the rough line and moves the ring at each pen move without React drawing the overlay again (decision 41 of the browser preview to-do)', () => {
    const { width, height } = VIEW.pipeline.canvas
    const drawn = vi.fn()
    const surface = renderCounted(drawn)
    fireEvent.pointerDown(surface, pointer(110, 220))
    const line = document.querySelector('path[data-tool="paint"]')
    const start = `${0.1 * width} ${0.2 * height}`
    expect(line).toHaveAttribute('d', `M${start} L${start}`)
    const renders = drawn.mock.calls.length

    fireEvent.pointerMove(surface, pointer(150, 220))
    fireEvent.pointerMove(surface, pointer(190, 260))

    expect(drawn).toHaveBeenCalledTimes(renders)
    expect(document.querySelector('path[data-tool="paint"]')).toBe(line)
    expect(line).toHaveAttribute(
      'd',
      `M${start} L${start} L${0.5 * width} ${0.2 * height} L${0.9 * width} ${0.6 * height}`,
    )
    expect(brushRing()).toHaveAttribute(
      'transform',
      `translate(${0.9 * width} ${0.6 * height})`,
    )
  })

  it('draws the rough line whole when React draws the overlay again', () => {
    const { width, height } = VIEW.pipeline.canvas
    const surface = renderOverlay()
    fireEvent.pointerDown(surface, pointer(110, 220))
    fireEvent.pointerMove(surface, pointer(150, 220))
    const grown = document
      .querySelector('path[data-tool="paint"]')
      ?.getAttribute('d')

    act(() => {
      useUiStore.getState().setBrush({ size: 9 })
    })

    expect(grown).toBe(
      `M${0.1 * width} ${0.2 * height} L${0.1 * width} ${0.2 * height} L${0.5 * width} ${0.2 * height}`,
    )
    expect(document.querySelector('path[data-tool="paint"]')).toHaveAttribute(
      'd',
      grown,
    )
  })

  it('draws nothing on a step that is not a pixel layer', () => {
    renderWithQuery(
      <OverlayContext value={{ size: { width: 10, height: 10 }, scale: 10 }}>
        <BrushOverlay
          documentId={DOCUMENT_ID}
          step={createSharpStep('blur')}
          target={{ kind: 'layer', step: createSharpStep('blur') }}
        />
      </OverlayContext>,
    )

    expect(
      screen.queryByRole('application', { name: 'Paint on the layer' }),
    ).not.toBeInTheDocument()
  })

  describe('the stroke being drawn, drawn by the engine (section 5.2 of the browser preview to-do)', () => {
    it('puts the stroke on the layer as it will be saved, anew at each change, ending as it is saved', async () => {
      const surface = renderOverlay()

      fireEvent.pointerDown(surface, pointer(110, 220))
      fireEvent.pointerMove(surface, pointer(150, 220))
      const [first] = liveStrokes()
      expect(first).toMatchObject({
        stepId: LAYER.id,
        stroke: { tool: 'paint' },
      })
      fireEvent.pointerMove(surface, pointer(190, 260))
      const [grown] = liveStrokes()
      expect(grown?.revision).toBeGreaterThan(first?.revision ?? Infinity)
      expect(grown?.stroke.id).toBe(first?.stroke.id)
      await act(async () => {
        fireEvent.pointerUp(surface, pointer(190, 260))
      })

      const sent = sentStroke() as { stroke: Stroke } | undefined
      expect(sent?.stroke.id).toBe(first?.stroke.id)
    })

    it('ends with the stroke as the server saves it once the pen lifts', () => {
      vi.mocked(applyEdit).mockReturnValue(new Promise(() => {}))
      const surface = renderOverlay()

      fireEvent.pointerDown(surface, pointer(110, 220))
      fireEvent.pointerMove(surface, pointer(150, 220))
      fireEvent.pointerMove(surface, pointer(190, 260))
      fireEvent.pointerUp(surface, pointer(190, 260))

      const sent = sentStroke() as { stroke: Stroke }
      expect(liveStrokes().map(({ stroke }) => stroke)).toEqual([
        savedStroke(sent.stroke),
      ])
    })

    it('keeps each stroke drawn until the plan has it, in the order they were drawn', () => {
      vi.mocked(applyEdit).mockReturnValue(new Promise(() => {}))
      const surface = renderOverlay()

      fireEvent.pointerDown(surface, pointer(110, 220))
      fireEvent.pointerUp(surface, pointer(110, 220))
      fireEvent.pointerDown(surface, pointer(150, 220))
      fireEvent.pointerMove(surface, pointer(160, 230))

      const [first, second] = liveStrokes()
      expect(liveStrokes()).toHaveLength(2)
      expect(brushStroke(first?.stroke).points).toEqual([[1, 2, 1]])
      expect(brushStroke(second?.stroke).points[0]).toEqual([5, 2, 1])
    })

    it('takes away a stroke dropped with Escape', () => {
      const surface = renderOverlay()

      fireEvent.pointerDown(surface, pointer(110, 220))
      fireEvent.pointerMove(surface, pointer(150, 220))
      fireEvent.keyDown(window, { key: 'Escape' })

      expect(liveStrokes()).toEqual([])
    })

    it('takes away a stroke the server did not keep', async () => {
      const surface = renderOverlay()

      fireEvent.pointerDown(surface, pointer(110, 220))
      await act(async () => {
        fireEvent.pointerUp(surface, pointer(110, 220))
      })

      expect(liveStrokes()).toEqual([])
    })

    it('takes its strokes away when the tool leaves the canvas', () => {
      vi.mocked(applyEdit).mockReturnValue(new Promise(() => {}))
      let rendered: RenderResult | undefined
      act(() => {
        rendered = renderWithQuery(
          <OverlayContext
            value={{ size: { width: 10, height: 10 }, scale: 10 }}
          >
            <BrushOverlay
              documentId={DOCUMENT_ID}
              step={LAYER}
              target={{ kind: 'layer', step: LAYER }}
            />
          </OverlayContext>,
        )
      })
      const surface = surfaceNamed('Paint on the layer')
      fireEvent.pointerDown(surface, pointer(110, 220))
      fireEvent.pointerUp(surface, pointer(110, 220))
      expect(liveStrokes()).toHaveLength(1)

      rendered?.unmount()

      expect(liveStrokes()).toEqual([])
    })

    it('takes each pen move straight to the strokes the engine draws, without React drawing the overlay again (decision 41)', () => {
      drawWithEngine()
      const drawn = vi.fn()
      const surface = renderCounted(drawn)
      fireEvent.pointerDown(surface, pointer(110, 220))
      const [first] = liveStrokes()
      const renders = drawn.mock.calls.length

      fireEvent.pointerMove(surface, pointer(150, 220))
      const [second] = liveStrokes()
      fireEvent.pointerMove(surface, pointer(190, 260))
      const [third] = liveStrokes()

      expect(drawn).toHaveBeenCalledTimes(renders)
      expect(brushStroke(first?.stroke).points).toHaveLength(1)
      expect(brushStroke(second?.stroke).points).toHaveLength(2)
      expect(brushStroke(third?.stroke).points).toHaveLength(3)
      expect(second?.revision).toBeGreaterThan(first?.revision ?? 0)
      expect(third?.revision).toBeGreaterThan(second?.revision ?? 0)
      expect(third?.stroke.id).toBe(first?.stroke.id)
    })

    it('draws no rough line where the engine draws the stroke', () => {
      drawWithEngine()
      const surface = renderOverlay()

      fireEvent.pointerDown(surface, pointer(110, 220))
      fireEvent.pointerMove(surface, pointer(150, 220))

      expect(liveStrokes()).toHaveLength(1)
      expect(surface.querySelectorAll('path')).toHaveLength(0)
    })

    it('draws the rough line where the engine draws the canvas but not the layer', () => {
      drawWithEngine()
      act(() => {
        useBrowserPictureStore.getState().setBrowserPlan(DOCUMENT_ID, {
          pendingStepIds: [],
          waitingLayerIds: [],
          outOfDateDepthIds: [],
          problems: [],
          error: 'The browser could not plan the picture.',
        })
      })
      const surface = renderOverlay()

      fireEvent.pointerDown(surface, pointer(110, 220))
      fireEvent.pointerMove(surface, pointer(150, 220))

      expect(surface.querySelectorAll('path')).toHaveLength(1)
    })

    it('lets a stroke go once the plan the engine draws has it saved', () => {
      vi.mocked(applyEdit).mockReturnValue(new Promise(() => {}))
      drawWithEngine()
      const surface = renderOverlay()
      fireEvent.pointerDown(surface, pointer(110, 220))
      fireEvent.pointerUp(surface, pointer(110, 220))
      const [drawn] = liveStrokes()

      drawWithEngine(drawn === undefined ? [] : [drawn.stroke])

      expect(liveStrokes()).toEqual([])
    })
  })
})
