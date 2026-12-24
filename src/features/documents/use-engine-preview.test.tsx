import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { PreviewStatus } from '@/features/documents/document-render'
import type {
  BrowserPlanned,
  EngineFrame,
} from '@/features/documents/document-render'
import { loadPictureInfo, loadTile } from '@/features/documents/load-picture'
import { enginePictures } from '@/features/documents/picture-loader'
import { SURFACE_REFRESH_MS } from '@/features/documents/surface-showing'
import { useEnginePreview } from '@/features/documents/use-engine-preview'
import { waitForJob } from '@/features/jobs/follow-job'
import type { JobView } from '@/features/jobs/job-view'
import { JobKind, JobState } from '@/server/jobs/job-types'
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
import { PIXEL_LAYER_VERSION } from '@/features/render-engine/versions/layer-versions'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { BrushStroke } from '@/features/painting/stroke'
import { requestPictureTiles } from '@/features/render/renders-client'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { useEngineSurfaceStore } from '@/store/engine-surface-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { queryWrapper } from '@/test/query-wrapper'
import { giveTiles } from '@/test/server-picture-fixtures'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { LiveStrokeOn } from '@/features/pipeline/plan/live-stroke'

vi.mock('@/features/documents/load-picture', () => ({
  loadPictureInfo: vi.fn(),
  loadTile: vi.fn(),
}))
vi.mock('@/features/render/renders-client', () => ({
  requestPictureTiles: vi.fn(),
  requestWorkflowPictureTiles: vi.fn(),
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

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
  show: vi.fn(),
  hide: vi.fn(),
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
      depthSteps: [],
      skipped: [],
    },
    pendingStepIds: [],
    waitingLayerIds: [],
    outOfDateDepthIds: [],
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

/** The job that makes the server's picture of `SERVER`. */
function tilesJob(state: JobState): JobView {
  return {
    id: 'tiles-job',
    kind: JobKind.Preview,
    state,
    progress: 1,
    ranOnCpu: false,
    result:
      state === JobState.Done
        ? {
            kind: JobKind.Preview,
            key: SERVER_KEY,
            width: 400,
            height: 300,
            pendingStepIds: [],
            waitingLayerIds: [],
            outOfDateDepthIds: [],
            problems: [],
          }
        : null,
    error: null,
    documentId: DOCUMENT_ID,
    workflowRunId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }
}

let client = createQueryClient()

beforeEach(() => {
  enginePictures.clear()
  resetStores()
  loadDocumentIntoEditor(documentView())
  vi.spyOn(renderEngine, 'client').mockReturnValue(engine)
  engine.render.mockImplementation(drawTargets)
  vi.mocked(loadTile).mockImplementation(async () => new FakeFrame(1, 1))
  client = createQueryClient()
  vi.mocked(requestPictureTiles).mockReturnValue(new Promise(() => undefined))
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

    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )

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

    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )

    await waitFor(() => expect(shown()?.frame).toBeDefined())
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(engine.render.mock.calls[0]?.[2]).toBeUndefined()
    expect(drawTimings.averages()).toBeUndefined()
  })
})

describe('the picture the browser engine shows (sections 4 and 5.1 of the browser preview to-do)', () => {
  it('draws a pipeline the browser can draw at once, asking the server for nothing', async () => {
    setPlan(CANVAS)

    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )

    await waitFor(() =>
      expect(shown()?.frame?.size).toEqual({ width: 40, height: 30 }),
    )
    expect(shown()?.status).toBe(PreviewStatus.Ready)
    expect(requestPictureTiles).not.toHaveBeenCalled()
    expect(loadPictureInfo).not.toHaveBeenCalled()
    expect(loadTile).not.toHaveBeenCalled()
  })

  it('asks the server for its part once the document is saved, and draws on it when it comes', async () => {
    let made: ((job: JobView) => void) | undefined
    vi.mocked(requestPictureTiles).mockResolvedValue(tilesJob(JobState.Waiting))
    vi.mocked(waitForJob).mockReturnValue(
      new Promise((resolve) => {
        made = resolve
      }),
    )
    setPlan(SERVER)

    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGl2),
      queryWrapper(client),
    )

    await waitFor(() =>
      expect(requestPictureTiles).toHaveBeenCalledWith({
        documentId: DOCUMENT_ID,
        throughStepId: 'step-2',
      }),
    )
    expect(shown()?.status).toBe(PreviewStatus.Rendering)
    await waitFor(() => expect(made).toBeDefined())
    made?.(tilesJob(JobState.Done))

    await waitFor(() =>
      expect(shown()).toMatchObject({
        status: PreviewStatus.Ready,
        frame: {
          key: `server:${SERVER_KEY}@0_0_0`,
          size: { width: 400, height: 300 },
        },
      }),
    )
    expect(requestPictureTiles).toHaveBeenCalledTimes(1)
  })

  it('draws on the server’s last picture, marked rendering, while edits wait to be saved', async () => {
    act(() => {
      usePipelineStore.getState().queueOperation(DOCUMENT_ID, { kind: 'undo' })
      giveTiles(client, DOCUMENT_ID, {
        throughStepId: 'step-2',
        key: OLD_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)

    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )

    await waitFor(() =>
      expect(shown()).toMatchObject({
        status: PreviewStatus.Rendering,
        frame: { key: `server:${OLD_KEY}@0_0_0` },
      }),
    )
    expect(requestPictureTiles).not.toHaveBeenCalled()
  })

  it('does not ask again for a server picture it has', async () => {
    act(() => {
      giveTiles(client, DOCUMENT_ID, {
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)

    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )

    await waitFor(() => expect(shown()?.status).toBe(PreviewStatus.Ready))
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(requestPictureTiles).not.toHaveBeenCalled()
  })

  it('does nothing while the server previews draw the canvas, or no engine has started', async () => {
    setPlan(CANVAS)

    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.Server),
      queryWrapper(client),
    )
    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.Starting),
      queryWrapper(client),
    )

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(engine.render).not.toHaveBeenCalled()
    expect(shown()).toBeUndefined()
  })

  it('keeps the last frame and says why when the engine could not draw', async () => {
    setPlan(CANVAS)
    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )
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
        error: 'The browser could not draw the picture.',
      }),
    )
  })

  it('says why when the picture could not be planned', async () => {
    setPlan({ ...CANVAS, plan: undefined, error: 'offline' })

    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )

    await waitFor(() =>
      expect(shown()).toEqual({
        status: PreviewStatus.Failed,
        error: 'offline',
      }),
    )
  })

  it('does not draw again a picture it shows already', async () => {
    act(() => {
      giveTiles(client, DOCUMENT_ID, {
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: { width: 400, height: 300 },
      })
    })
    setPlan(SERVER)
    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )
    await waitFor(() => expect(shown()?.frame).toBeDefined())

    setPlan({ ...SERVER })

    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(loadTile).toHaveBeenCalledTimes(1)
    expect(engine.render).toHaveBeenCalledTimes(1)
  })

  it('draws the tiles on screen as sharp as the zoom needs once the view settles (decisions 27 and 28)', async () => {
    act(() => {
      giveTiles(client, DOCUMENT_ID, {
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
    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )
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
            version: PIXEL_LAYER_VERSION,
          },
        ],
      },
    }
    const STROKE: BrushStroke = {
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

    /** The stroke as far as it is drawn at a change of it: each change adds a point, as a move of the pen does. */
    function strokeAt(revision: number): BrushStroke {
      return {
        ...STROKE,
        points: [...STROKE.points, [30, 20 + revision * 2, 1]],
      }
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
      renderHook(
        () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
        queryWrapper(client),
      )
      await waitFor(() => expect(shown()?.frame).toBeDefined())
      expect(strokesKeys()).toEqual([])

      act(() => {
        useBrowserPictureStore.getState().setLiveStrokes(DOCUMENT_ID, [
          {
            stepId: LAYER_ID,
            on: LiveStrokeOn.Layer,
            stroke: strokeAt(1),
            revision: 1,
          },
        ])
      })
      await waitFor(() => expect(strokesKeys()).toHaveLength(1))

      act(() => {
        useBrowserPictureStore.getState().setLiveStrokes(DOCUMENT_ID, [
          {
            stepId: LAYER_ID,
            on: LiveStrokeOn.Layer,
            stroke: strokeAt(2),
            revision: 2,
          },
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
      }, queryWrapper(client))
      await waitFor(() => expect(shown()?.frame).toBeDefined())
      const laidOut =
        useBrowserPictureStore.getState().enginePreviews[DOCUMENT_ID]
      const saved = shown()?.frame
      const before = renders

      for (const revision of [1, 2]) {
        useBrowserPictureStore.getState().setLiveStrokes(DOCUMENT_ID, [
          {
            stepId: LAYER_ID,
            on: LiveStrokeOn.Layer,
            stroke: strokeAt(revision),
            revision,
          },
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
      renderHook(
        () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
        queryWrapper(client),
      )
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
          useBrowserPictureStore.getState().setLiveStrokes(DOCUMENT_ID, [
            {
              stepId: LAYER_ID,
              on: LiveStrokeOn.Layer,
              stroke: strokeAt(revision),
              revision,
            },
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
      const view = renderHook(
        () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
        queryWrapper(client),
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
        useBrowserPictureStore.getState().setLiveStrokes(DOCUMENT_ID, [
          {
            stepId: LAYER_ID,
            on: LiveStrokeOn.Layer,
            stroke: strokeAt(1),
            revision: 1,
          },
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

describe('the engine’s own canvas on the page (decisions 41, 45 and 46 of the browser preview to-do)', () => {
  const LAYER_ID = 'layer-1'
  const PAINTING: BrowserPlanned = {
    ...CANVAS,
    plan: {
      ...(CANVAS.plan as BrowserRenderPlan),
      steps: [
        {
          stepId: LAYER_ID,
          step: { kind: 'layer', ...DEFAULT_LAYER_SETTINGS },
          version: PIXEL_LAYER_VERSION,
        },
      ],
    },
  }

  /** The stroke as far as it is drawn at a change of it: each change adds a point, as a move of the pen does. */
  function strokeAt(revision: number): BrushStroke {
    return {
      ...STROKE,
      points: [...STROKE.points, [30, 20 + revision * 2, 1]],
    }
  }
  const STROKE: BrushStroke = {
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

  function surface() {
    return useEngineSurfaceStore.getState()
  }

  function paint(revision: number): void {
    act(() => {
      useBrowserPictureStore.getState().setLiveStrokes(DOCUMENT_ID, [
        {
          stepId: LAYER_ID,
          on: LiveStrokeOn.Layer,
          stroke: strokeAt(revision),
          revision,
        },
      ])
    })
  }

  /** The document's canvas open on the page with an engine's canvas to take, and its first picture drawn on that canvas. */
  async function onCanvas(): Promise<{ unmount: () => void }> {
    setPlan(PAINTING)
    const hook = renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )
    await waitFor(() => expect(shown()?.frame).toBeDefined())
    act(() => {
      surface().claim(DOCUMENT_ID)
    })
    await waitFor(() => expect(surface().visible).toBe(true))
    return hook
  }

  beforeEach(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = vi.fn(
      () => ({}) as OffscreenCanvas,
    )
    surface().take()
    engine.show.mockImplementation(async () => true)
  })

  afterEach(() => {
    Reflect.deleteProperty(
      HTMLCanvasElement.prototype,
      'transferControlToOffscreen',
    )
  })

  it('draws the tiles on top on the canvas once the first frame is shown and the canvas is the document’s, then shows the canvas', async () => {
    await onCanvas()

    const frame = shown()?.frame
    expect(engine.render).toHaveBeenCalledTimes(1)
    expect(engine.show).toHaveBeenCalledTimes(1)
    const [request, placed] = engine.show.mock.calls[0] ?? []
    expect(request.targets).toEqual([frame?.key])
    expect(placed).toEqual({
      width: 40,
      height: 30,
      places: [{ key: frame?.key, left: 0, top: 0 }],
    })
    expect(surface().showing).toMatchObject({
      of: DOCUMENT_ID,
      keys: new Set([frame?.key]),
    })
  })

  it('draws each change straight on the canvas with nothing read back, and the tiles again only once the picture rests', async () => {
    await onCanvas()
    const first = shown()?.frame

    paint(1)
    await waitFor(() => expect(engine.show).toHaveBeenCalledTimes(2))
    paint(2)
    await waitFor(() => expect(engine.show).toHaveBeenCalledTimes(3))

    expect(engine.render).toHaveBeenCalledTimes(1)
    expect(shown()?.frame).toBe(first)
    expect(surface().frames).toBe(3)
    expect(surface().visible).toBe(true)

    await waitFor(() => expect(engine.render).toHaveBeenCalledTimes(2), {
      timeout: SURFACE_REFRESH_MS * 4,
    })
    await waitFor(() => expect(shown()?.frame).not.toBe(first))
    expect([...(shown()?.frame?.bitmaps.keys() ?? [])]).toEqual([
      ...(surface().showing?.keys ?? []),
    ])
    expect(engine.show).toHaveBeenCalledTimes(3)
  })

  it('keeps drawing tiles while the canvas is not the document’s to take', async () => {
    setPlan(PAINTING)
    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )
    await waitFor(() => expect(shown()?.frame).toBeDefined())
    act(() => {
      surface().claim('another-document')
    })

    paint(1)

    await waitFor(() => expect(engine.render).toHaveBeenCalledTimes(2))
    expect(engine.show).not.toHaveBeenCalled()
  })

  it('draws tiles when the view moves, then lays the canvas out for the new view', async () => {
    setPlan(SERVER)
    act(() => {
      giveTiles(client, DOCUMENT_ID, {
        throughStepId: 'step-2',
        key: SERVER_KEY,
        size: LARGE,
      })
    })
    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )
    await waitFor(() => expect(shown()?.frame).toBeDefined())
    act(() => {
      surface().claim(DOCUMENT_ID)
    })
    await waitFor(() => expect(surface().visible).toBe(true))
    const whole = surface().showing?.layout.key

    act(() => {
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

    await waitFor(() => expect(shown()?.frame?.detail).toBeDefined())
    await waitFor(() => expect(surface().showing?.layout.key).not.toBe(whole))
    expect(surface().showing?.layout.level).toBe(0)
    await waitFor(() => expect(surface().visible).toBe(true))
  })

  it('draws tiles, and does not ask again, when the engine cannot show the canvas', async () => {
    engine.show.mockImplementation(async () => false)
    setPlan(PAINTING)
    renderHook(
      () => useEnginePreview(DOCUMENT_ID, EngineStatus.WebGpu),
      queryWrapper(client),
    )
    await waitFor(() => expect(shown()?.frame).toBeDefined())
    act(() => {
      surface().claim(DOCUMENT_ID)
    })
    await waitFor(() => expect(surface().refused).toBeDefined())

    paint(1)
    await waitFor(() => expect(engine.render).toHaveBeenCalledTimes(2))
    paint(2)
    await waitFor(() => expect(engine.render).toHaveBeenCalledTimes(3))

    expect(engine.show).toHaveBeenCalledTimes(1)
    expect(surface().visible).toBe(false)
  })

  it('clears the canvas when the document’s place on the page closes, or its canvas stops being drawn', async () => {
    await onCanvas()
    act(() => {
      surface().release(DOCUMENT_ID)
    })
    expect(engine.hide).toHaveBeenCalledTimes(1)
    expect(surface().showing).toBeUndefined()

    act(() => {
      surface().claim(DOCUMENT_ID)
    })
    await waitFor(() => expect(surface().showing).toBeDefined())
    const hook = renderHook(() => undefined)
    hook.unmount()
    expect(engine.hide).toHaveBeenCalledTimes(1)
  })

  it('clears the canvas when the document’s canvas closes', async () => {
    const hook = await onCanvas()

    hook.unmount()

    expect(engine.hide).toHaveBeenCalledTimes(1)
    expect(surface().showing).toBeUndefined()
  })
})
