import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import type {
  BrowserPlanned,
  EngineFrame,
} from '@/features/documents/document-render'
import { loadPictureInfo, loadTile } from '@/features/documents/load-picture'
import { enginePictures } from '@/features/documents/picture-loader'
import { refreshServerPicture } from '@/features/documents/server-picture-sync'
import { useEnginePreview } from '@/features/documents/use-engine-preview'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import {
  DRAW_TIMING_EVENT,
  DrawStep,
  drawTimings,
} from '@/features/documents/draw-timings'
import type {
  ImageSupply,
  RenderTiming,
} from '@/features/render-engine/render-engine-client'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type { PixelSource } from '@/features/render-engine/renderer'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import { IMAGE_LAYER_VERSION } from '@/features/render-engine/versions/layer-versions'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { Stroke } from '@/features/painting/stroke'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

vi.mock('@/features/documents/load-picture', () => ({
  loadPictureInfo: vi.fn(),
  loadTile: vi.fn(),
}))
vi.mock('@/features/documents/server-picture-sync', () => ({
  refreshServerPicture: vi.fn(),
}))

const SERVER_KEY = 'a'.repeat(64)
const OLD_KEY = 'b'.repeat(64)
const LARGE = { width: 2000, height: 1500 }

/** What the fake engine says a render took. */
const RENDER_TIMING: RenderTiming = {
  totalMs: 20,
  checkMs: 1,
  drawMs: 2,
  presentMs: 3,
}

const engine = {
  start: vi.fn(),
  stop: vi.fn(),
  render: vi.fn(),
  readPixels: vi.fn(),
}

/** Draws each target as a fake frame, asking for every image it is sent without pixels. */
async function drawTargets(
  request: RenderRequest,
  supply?: ImageSupply,
  timed?: (timing: RenderTiming) => void,
): Promise<ReadonlyMap<string, ImageBitmap>> {
  const images: string[] = []
  for (const node of request.nodes) {
    if (node.kind === RenderNodeKind.Image) images.push(node.key)
  }
  if (images.length > 0) closeSupplied(await supply?.(images))
  timed?.(RENDER_TIMING)
  return new Map(request.targets.map((key) => [key, new FakeFrame(1, 1)]))
}

function closeSupplied(
  sources: ReadonlyMap<string, PixelSource> | undefined,
): void {
  for (const source of sources?.values() ?? []) {
    if (source.kind === PixelSourceKind.Bitmap) source.bitmap.close()
  }
}

function planned(start: BrowserRenderPlan['start']): BrowserPlanned {
  return {
    plan: {
      start,
      steps: [],
      pending: [],
      standIns: [],
      waitingLayerIds: [],
      skipped: [],
    },
    pendingStepIds: [],
    waitingLayerIds: [],
    problems: [],
  }
}

const CANVAS: BrowserPlanned = planned({
  kind: BrowserStartKind.Canvas,
  canvas: canvasOfSize(40, 30),
})
const SERVER: BrowserPlanned = planned({
  kind: BrowserStartKind.Server,
  throughStepId: 'step-2',
  key: SERVER_KEY,
})

function setPlan(plan: BrowserPlanned): void {
  act(() => {
    useBrowserPictureStore.getState().setBrowserPlan(DOCUMENT_ID, plan)
  })
}

/** What the engine shows of the document: its status, and the frame the tiles draw. */
function shown():
  | { status: PreviewStatus; frame?: EngineFrame; error?: string }
  | undefined {
  const state = useBrowserPictureStore.getState()
  const preview = state.enginePreviews[DOCUMENT_ID]
  const frame = state.engineFrames[DOCUMENT_ID]
  if (preview === undefined) return undefined
  return {
    status: preview.status,
    ...(frame === undefined ? {} : { frame }),
    ...(preview.error === undefined ? {} : { error: preview.error }),
  }
}

beforeEach(() => {
  enginePictures.clear()
  resetStores()
  loadDocumentIntoEditor(documentView())
  vi.spyOn(renderEngine, 'client').mockReturnValue(engine)
  engine.render.mockImplementation(drawTargets)
  vi.mocked(loadTile).mockImplementation(async () => new FakeFrame(1, 1))
  vi.mocked(refreshServerPicture).mockResolvedValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  drawTimings.clear()
})

describe('how long drawing the canvas takes, while debugging', () => {
  it('reports the steps of each draw once its picture is on screen', async () => {
    const heard = vi.fn()
    const listen = (event: Event): void => {
      if (event instanceof CustomEvent) heard(event.detail)
    }
    window.addEventListener(DRAW_TIMING_EVENT, listen)
    act(() => {
      useUiStore.getState().setDebug(true)
    })
    setPlan(CANVAS)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    try {
      await waitFor(() => expect(heard).toHaveBeenCalledTimes(1))
    } finally {
      window.removeEventListener(DRAW_TIMING_EVENT, listen)
    }
    expect(shown()?.frame).toBeDefined()
    expect(heard).toHaveBeenCalledWith({
      [DrawStep.Sizes]: expect.any(Number),
      [DrawStep.Plan]: expect.any(Number),
      [DrawStep.Send]: 14,
      [DrawStep.Check]: 1,
      [DrawStep.Draw]: 2,
      [DrawStep.ReadBack]: 3,
      [DrawStep.Show]: expect.any(Number),
    })
    expect(drawTimings.averages()).toBeDefined()
  })

  it('times nothing when not debugging', async () => {
    setPlan(CANVAS)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() => expect(shown()?.frame).toBeDefined())
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(engine.render.mock.calls[0]?.[2]).toBeUndefined()
    expect(drawTimings.averages()).toBeUndefined()
  })
})

describe('the picture the browser engine shows (sections 4 and 5.1 of the browser preview to-do)', () => {
  it('draws a pipeline the browser can draw at once, asking the server for nothing', async () => {
    setPlan(CANVAS)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() =>
      expect(shown()?.frame?.size).toEqual({ width: 40, height: 30 }),
    )
    expect(shown()?.status).toBe(PreviewStatus.Ready)
    expect(refreshServerPicture).not.toHaveBeenCalled()
    expect(loadPictureInfo).not.toHaveBeenCalled()
    expect(loadTile).not.toHaveBeenCalled()
  })

  it('asks the server for its part once the document is saved, and draws on it when it comes', async () => {
    setPlan(SERVER)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGl2))

    await waitFor(() =>
      expect(refreshServerPicture).toHaveBeenCalledWith(
        DOCUMENT_ID,
        'step-2',
        expect.any(AbortSignal),
      ),
    )
    expect(shown()?.status).toBe(PreviewStatus.Rendering)
    act(() => {
      useBrowserPictureStore.getState().setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: { width: 400, height: 300 },
      })
    })

    await waitFor(() =>
      expect(shown()).toMatchObject({
        status: PreviewStatus.Ready,
        frame: {
          key: `server:${SERVER_KEY}@0_0_0`,
          size: { width: 400, height: 300 },
        },
      }),
    )
    expect(refreshServerPicture).toHaveBeenCalledTimes(1)
  })

  it('draws on the server’s last picture, marked rendering, while edits wait to be saved', async () => {
    act(() => {
      usePipelineStore.getState().queueOperation(DOCUMENT_ID, { kind: 'undo' })
      useBrowserPictureStore.getState().setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: OLD_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() =>
      expect(shown()).toMatchObject({
        status: PreviewStatus.Rendering,
        frame: { key: `server:${OLD_KEY}@0_0_0` },
      }),
    )
    expect(refreshServerPicture).not.toHaveBeenCalled()
  })

  it('does not ask again for a server picture it has', async () => {
    act(() => {
      useBrowserPictureStore.getState().setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() => expect(shown()?.status).toBe(PreviewStatus.Ready))
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(refreshServerPicture).not.toHaveBeenCalled()
  })

  it('does nothing while the server previews draw the canvas, or no engine has started', async () => {
    setPlan(CANVAS)

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.Server))
    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.Starting))

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(engine.render).not.toHaveBeenCalled()
    expect(shown()).toBeUndefined()
  })

  it('keeps the last frame and says why when the engine could not draw', async () => {
    setPlan(CANVAS)
    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))
    await waitFor(() => expect(shown()?.frame).toBeDefined())
    const frame = shown()?.frame
    engine.render.mockRejectedValueOnce(new Error('The GPU was lost.'))

    setPlan(
      planned({ kind: BrowserStartKind.Canvas, canvas: canvasOfSize(50, 30) }),
    )

    await waitFor(() =>
      expect(shown()).toEqual({
        status: PreviewStatus.Failed,
        frame,
        error: 'The GPU was lost.',
      }),
    )
  })

  it('says why when the picture could not be planned', async () => {
    setPlan({ ...CANVAS, plan: undefined, error: 'offline' })

    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))

    await waitFor(() =>
      expect(shown()).toEqual({
        status: PreviewStatus.Failed,
        error: 'offline',
      }),
    )
  })

  it('does not draw again a picture it shows already', async () => {
    act(() => {
      useBrowserPictureStore.getState().setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)
    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))
    await waitFor(() => expect(shown()?.frame).toBeDefined())

    setPlan({ ...SERVER })

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(loadTile).toHaveBeenCalledTimes(1)
    expect(engine.render).toHaveBeenCalledTimes(1)
  })

  it('draws the tiles on screen as sharp as the zoom needs once the view settles (decisions 27 and 28)', async () => {
    act(() => {
      const store = useBrowserPictureStore.getState()
      store.setServerPicture(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: LARGE,
      })
      useUiStore.getState().setViewFrame(DOCUMENT_ID, {
        viewWidth: 800,
        viewHeight: 600,
        pictureWidth: LARGE.width,
        pictureHeight: LARGE.height,
        pixelRatio: 1,
      })
      useUiStore
        .getState()
        .setViewport(DOCUMENT_ID, { zoom: 1, x: 0.5, y: 0.5 })
    })
    setPlan(SERVER)
    renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))
    await waitFor(() => expect(shown()?.frame?.detail?.level).toBe(0))
    const before = shown()?.frame

    act(() => {
      useUiStore
        .getState()
        .setViewport(DOCUMENT_ID, { zoom: 0.5, x: 0.5, y: 0.5 })
    })

    await waitFor(() => expect(shown()?.frame?.detail?.level).toBe(1))
    const after = shown()?.frame
    expect(after?.key).toBe(before?.key)
    expect(after?.bitmaps.get(after?.key ?? '')).toBe(
      before?.bitmaps.get(after?.key ?? ''),
    )
  })

  describe('the stroke being drawn (section 5.2)', () => {
    const LAYER_ID = 'painted-layer'
    const PAINTING: BrowserPlanned = {
      ...CANVAS,
      plan: {
        ...(CANVAS.plan as BrowserRenderPlan),
        steps: [
          {
            stepId: LAYER_ID,
            step: { kind: 'layer', ...DEFAULT_LAYER_SETTINGS },
            version: IMAGE_LAYER_VERSION,
          },
        ],
      },
    }
    const STROKE: Stroke = {
      tool: 'paint',
      id: '00000000-0000-4000-8000-000000000001',
      colour: '#ff0000',
      brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
      points: [
        [10, 10, 1],
        [30, 20, 1],
      ],
      clip: [
        [0, 0],
        [40, 0],
        [40, 30],
        [0, 30],
      ],
    }

    /** The keys of the nodes that draw strokes, in every render asked for. */
    function strokesKeys(): string[] {
      const keys: string[] = []
      for (const [request] of engine.render.mock.calls as Array<
        [RenderRequest]
      >) {
        for (const node of request.nodes) {
          if (
            node.kind === RenderNodeKind.Strokes ||
            node.kind === RenderNodeKind.Laid
          )
            keys.push(node.key)
        }
      }
      return keys
    }

    it('draws it with the engine as it will be saved, and again at each change', async () => {
      setPlan(PAINTING)
      renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))
      await waitFor(() => expect(shown()?.frame).toBeDefined())
      expect(strokesKeys()).toEqual([])

      act(() => {
        useBrowserPictureStore
          .getState()
          .setLiveStrokes(DOCUMENT_ID, [
            { stepId: LAYER_ID, stroke: STROKE, revision: 1 },
          ])
      })
      await waitFor(() => expect(strokesKeys()).toHaveLength(1))

      act(() => {
        useBrowserPictureStore
          .getState()
          .setLiveStrokes(DOCUMENT_ID, [
            { stepId: LAYER_ID, stroke: STROKE, revision: 2 },
          ])
      })
      await waitFor(() => expect(new Set(strokesKeys()).size).toBe(2))
    })

    it('draws each change of it straight from the store, and shows each frame, without React drawing anything again (decision 41)', async () => {
      setPlan(PAINTING)
      let renders = 0
      renderHook(() => {
        renders += 1
        useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu)
      })
      await waitFor(() => expect(shown()?.frame).toBeDefined())
      const laidOut =
        useBrowserPictureStore.getState().enginePreviews[DOCUMENT_ID]
      const saved = shown()?.frame
      const before = renders

      for (const revision of [1, 2]) {
        useBrowserPictureStore
          .getState()
          .setLiveStrokes(DOCUMENT_ID, [
            { stepId: LAYER_ID, stroke: STROKE, revision },
          ])
        await waitFor(() => expect(new Set(strokesKeys()).size).toBe(revision))
      }
      await waitFor(() => expect(engine.render).toHaveBeenCalledTimes(3))
      await waitFor(() => expect(shown()?.frame?.key).not.toBe(saved?.key))

      expect(renders).toBe(before)
      const now = useBrowserPictureStore.getState().enginePreviews[DOCUMENT_ID]
      expect(now).toBe(laidOut)
      expect(now?.shown?.picture).toBe(saved?.key)
    })

    it('shows a frame the engine has drawn even when the stroke changed while it drew, then draws only the latest change', async () => {
      setPlan(PAINTING)
      renderHook(() => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu))
      await waitFor(() => expect(shown()?.frame).toBeDefined())

      const drawn = new FakeFrame(1, 1)
      let finish: (() => void) | undefined
      engine.render.mockImplementationOnce(
        (request: RenderRequest) =>
          new Promise<ReadonlyMap<string, ImageBitmap>>((resolve) => {
            finish = () => {
              resolve(new Map(request.targets.map((key) => [key, drawn])))
            }
          }),
      )
      const live = (revision: number) => {
        act(() => {
          useBrowserPictureStore
            .getState()
            .setLiveStrokes(DOCUMENT_ID, [
              { stepId: LAYER_ID, stroke: STROKE, revision },
            ])
        })
      }
      const framesShown: unknown[][] = []
      const unsubscribe = useBrowserPictureStore.subscribe((state) => {
        const frame = state.engineFrames[DOCUMENT_ID]
        if (frame !== undefined) framesShown.push([...frame.bitmaps.values()])
      })
      live(1)
      await waitFor(() => expect(finish).toBeDefined())
      live(2)
      live(3)

      await act(async () => {
        finish?.()
      })
      await waitFor(() => expect(new Set(strokesKeys()).size).toBe(2))
      unsubscribe()

      expect(framesShown.some((bitmaps) => bitmaps.includes(drawn))).toBe(true)
      expect(engine.render).toHaveBeenCalledTimes(3)
    })

    it('drops a frame still drawing when the canvas closes', async () => {
      setPlan(PAINTING)
      const view = renderHook(() =>
        useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      )
      await waitFor(() => expect(shown()?.frame).toBeDefined())
      const before = shown()?.frame

      const drawn = new FakeFrame(1, 1)
      let finish: (() => void) | undefined
      engine.render.mockImplementationOnce(
        (request: RenderRequest) =>
          new Promise<ReadonlyMap<string, ImageBitmap>>((resolve) => {
            finish = () => {
              resolve(new Map(request.targets.map((key) => [key, drawn])))
            }
          }),
      )
      act(() => {
        useBrowserPictureStore
          .getState()
          .setLiveStrokes(DOCUMENT_ID, [
            { stepId: LAYER_ID, stroke: STROKE, revision: 1 },
          ])
      })
      await waitFor(() => expect(finish).toBeDefined())

      view.unmount()
      await act(async () => {
        finish?.()
      })

      expect(shown()?.frame).toBe(before)
      expect(drawn.width).toBe(0)
    })
  })
})
