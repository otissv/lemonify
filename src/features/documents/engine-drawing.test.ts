import { afterEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import type {
  EngineFrame,
  ServerPicture,
} from '@/features/documents/document-render'
import {
  StartSourceKind,
  drawEnginePicture,
  engineStatusOf,
  startSourceOf,
} from '@/features/documents/engine-drawing'
import type { DrawInput } from '@/features/documents/engine-drawing'
import { documentPictureUrl } from '@/features/documents/image-urls'
import { PictureLoader } from '@/features/documents/picture-loader'
import { engineViews } from '@/features/documents/screen-tiles'
import type { ScreenView } from '@/features/documents/screen-tiles'
import { StepViewPart } from '@/features/overlay/step-view'
import { canvasOfSize } from '@/features/pipeline/canvas'
import type { PictureSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import type {
  ImageSupply,
  RenderTiming,
} from '@/features/render-engine/render-engine-client'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import { PIXEL_LAYER_VERSION } from '@/features/render-engine/versions/layer-versions'
import type { TileAddress } from '@/lib/images/tile-pyramid'

const DOC_PICTURES = (key: string): string => documentPictureUrl('doc', key)

const SERVER_KEY = 'a'.repeat(64)
const OTHER_KEY = 'b'.repeat(64)
const LARGE: PictureSize = { width: 2000, height: 1500 }

function plan(start: BrowserRenderPlan['start']): BrowserRenderPlan {
  return {
    start,
    steps: [],
    pending: [],
    standIns: [],
    waitingLayerIds: [],
    depthSteps: [],
    skipped: [],
  }
}

const CANVAS_PLAN = plan({
  kind: BrowserStartKind.Canvas,
  canvas: canvasOfSize(40, 30),
})
const SERVER_PLAN = plan({
  kind: BrowserStartKind.Server,
  throughStepId: 'step-2',
  key: SERVER_KEY,
})
const SERVER_PICTURE = documentPictureUrl('doc', SERVER_KEY)

/** What the fake engine says a render took. */
const RENDER_TIMING: RenderTiming = {
  totalMs: 20,
  checkMs: 1,
  drawMs: 2,
  presentMs: 3,
}

/** The keys of the images a request sends without pixels, which a worker that keeps none asks for. */
function imageKeys(request: RenderRequest): string[] {
  const keys: string[] = []
  for (const node of request.nodes) {
    if (node.kind === RenderNodeKind.Image && node.source === undefined)
      keys.push(node.key)
  }
  return keys
}

/** A render engine that keeps no images, and draws each target as a fake frame. */
function client() {
  const supplied: Array<ReadonlyMap<string, unknown>> = []
  const drawn: FakeFrame[] = []
  const render = vi.fn(
    async (
      request: RenderRequest,
      supply?: ImageSupply,
      timed?: (timing: RenderTiming) => void,
    ) => {
      const keys = imageKeys(request)
      if (keys.length > 0 && supply !== undefined)
        supplied.push(await supply(keys))
      const frames = new Map<string, ImageBitmap>()
      for (const target of request.targets) {
        const frame = new FakeFrame(1, 1)
        drawn.push(frame)
        frames.set(target, frame)
      }
      timed?.(RENDER_TIMING)
      return frames
    },
  )
  return {
    start: vi.fn(),
    stop: vi.fn(),
    render,
    readPixels: vi.fn(),
    show: vi.fn(),
    hide: vi.fn(),
    supplied,
    drawn,
  }
}

/** Pictures kept as tiles, by address, read through fakes that count what is read. */
function pictures(sizes: Record<string, PictureSize> = {}) {
  const tiles: FakeFrame[] = []
  const info = vi.fn(async (picture: string) => {
    const size = sizes[picture]
    if (size === undefined) throw new Error(`No picture at ${picture}.`)
    return size
  })
  const tile = vi.fn(
    async (_picture: string, _tile: TileAddress): Promise<ImageBitmap> => {
      const frame = new FakeFrame(1, 1)
      tiles.push(frame)
      return frame
    },
  )
  return { loader: new PictureLoader({ info, tile }), info, tile, tiles }
}

function server(overrides: Partial<ServerPicture> = {}): ServerPicture {
  return {
    status: PreviewStatus.Ready,
    throughStepId: 'step-2',
    key: SERVER_KEY,
    size: { width: 400, height: 300 },
    ...overrides,
  }
}

function serverStart(size: PictureSize): DrawInput['start'] {
  return {
    kind: StartSourceKind.Tiled,
    picture: SERVER_PICTURE,
    key: `server:${SERVER_KEY}`,
    size,
  }
}

/** The canvas at 100%, centred on the picture, in a window of 800 by 600. */
function screenOf(size: PictureSize, zoom = 1): ScreenView {
  return {
    viewport: { zoom, x: 0.5, y: 0.5 },
    frame: {
      viewWidth: 800,
      viewHeight: 600,
      pictureWidth: size.width,
      pictureHeight: size.height,
      pixelRatio: 1,
    },
  }
}

function draw(
  input: DrawInput,
  engine = client(),
  read = pictures(),
  signal = new AbortController().signal,
): Promise<EngineFrame | undefined> {
  return drawEnginePicture(input, engine, read.loader, signal)
}

function frameKeys(frame: EngineFrame | undefined): string[] {
  return [
    ...(frame?.overview.tiles ?? []),
    ...(frame?.detail?.tiles ?? []),
  ].map(({ key }) => key)
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('where the engine picture starts from', () => {
  it('is the blank canvas, with nothing to fetch', () => {
    expect(startSourceOf(DOC_PICTURES, CANVAS_PLAN, undefined)).toEqual({
      kind: StartSourceKind.Canvas,
    })
  })

  it('is an AI result’s preview copy, kept as tiles', () => {
    const start = startSourceOf(
      DOC_PICTURES,
      plan({
        kind: BrowserStartKind.Image,
        path: '/api/v1/preview-copies/ai-results/k',
      }),
      undefined,
    )

    expect(start).toEqual({
      kind: StartSourceKind.Tiled,
      picture: '/api/v1/preview-copies/ai-results/k',
      key: 'image:/api/v1/preview-copies/ai-results/k',
    })
  })

  it('is the server’s last picture through the same step, even one made before the latest change', () => {
    const start = startSourceOf(
      DOC_PICTURES,
      SERVER_PLAN,
      server({ key: OTHER_KEY }),
    )

    expect(start).toEqual({
      kind: StartSourceKind.Tiled,
      picture: documentPictureUrl('doc', OTHER_KEY),
      key: `server:${OTHER_KEY}`,
      size: { width: 400, height: 300 },
    })
  })

  it('is not there yet when the server has no picture through that step', () => {
    expect(startSourceOf(DOC_PICTURES, SERVER_PLAN, undefined)).toBeUndefined()
    expect(
      startSourceOf(
        DOC_PICTURES,
        SERVER_PLAN,
        server({ throughStepId: 'step-1' }),
      ),
    ).toBeUndefined()
  })
})

describe('whether the engine picture is up to date (decision 5)', () => {
  it('is, when the browser draws it all', () => {
    expect(engineStatusOf(CANVAS_PLAN, undefined)).toEqual({
      status: PreviewStatus.Ready,
    })
  })

  it('is rendering while the server’s part is not the one the plan needs', () => {
    expect(engineStatusOf(SERVER_PLAN, undefined).status).toBe(
      PreviewStatus.Rendering,
    )
    expect(engineStatusOf(SERVER_PLAN, server({ key: OTHER_KEY })).status).toBe(
      PreviewStatus.Rendering,
    )
    expect(
      engineStatusOf(SERVER_PLAN, server({ status: PreviewStatus.Rendering }))
        .status,
    ).toBe(PreviewStatus.Rendering)
    expect(engineStatusOf(SERVER_PLAN, server())).toEqual({
      status: PreviewStatus.Ready,
    })
  })

  it('has failed when the server could not make its part', () => {
    expect(
      engineStatusOf(
        SERVER_PLAN,
        server({ status: PreviewStatus.Failed, error: 'Broken.' }),
      ),
    ).toEqual({ status: PreviewStatus.Failed, error: 'Broken.' })
  })
})

describe('drawing the engine picture in tiles (section 5.1 of the browser preview to-do)', () => {
  it('draws the whole of a blank canvas in one tile, fetching nothing, before the window is measured', async () => {
    const engine = client()
    const read = pictures()
    const view = { stepId: 's', part: StepViewPart.Output }

    const frame = await draw(
      { plan: CANVAS_PLAN, view, start: { kind: StartSourceKind.Canvas } },
      engine,
      read,
    )

    expect(read.info).not.toHaveBeenCalled()
    expect(read.tile).not.toHaveBeenCalled()
    expect(engine.render).toHaveBeenCalledTimes(1)
    const request = engine.render.mock.calls[0]?.[0]
    expect(request?.targets).toEqual([frame?.key])
    expect(frame).toMatchObject({
      size: { width: 40, height: 30 },
      overview: {
        level: 0,
        drawn: { width: 40, height: 30 },
        tiles: [{ tile: { level: 0, column: 0, row: 0 } }],
      },
      view,
    })
    expect(frame?.detail).toBeUndefined()
    expect(frame?.bitmaps.get(frame.key)).toBe(engine.drawn[0])
  })

  it('reads the server’s picture tile by tile when the engine asks, at the size the server gave', async () => {
    const engine = client()
    const read = pictures()

    const frame = await draw(
      {
        plan: SERVER_PLAN,
        view: undefined,
        start: serverStart({ width: 400, height: 300 }),
      },
      engine,
      read,
    )

    expect(read.info).not.toHaveBeenCalled()
    expect(read.tile).toHaveBeenCalledWith(
      SERVER_PICTURE,
      { level: 0, column: 0, row: 0 },
      expect.any(AbortSignal),
    )
    expect(engine.supplied).toEqual([
      new Map([
        [
          `server:${SERVER_KEY}@0_0_0`,
          { kind: PixelSourceKind.Bitmap, bitmap: read.tiles[0] },
        ],
      ]),
    ])
    expect(frame?.size).toEqual({ width: 400, height: 300 })
  })

  it('reads the size of a picture it does not know yet', async () => {
    const path = '/api/v1/preview-copies/ai-results/k'
    const read = pictures({ [path]: { width: 30, height: 20 } })

    const frame = await draw(
      {
        plan: plan({ kind: BrowserStartKind.Image, path }),
        view: undefined,
        start: {
          kind: StartSourceKind.Tiled,
          picture: path,
          key: `image:${path}`,
        },
      },
      client(),
      read,
    )

    expect(read.info).toHaveBeenCalledWith(path, expect.any(AbortSignal))
    expect(frame?.size).toEqual({ width: 30, height: 20 })
  })

  it('draws the part on screen as sharp as the zoom needs, over the whole picture small (decisions 27 and 28)', async () => {
    const engine = client()
    const screen = screenOf(LARGE)

    const frame = await draw(
      { plan: SERVER_PLAN, view: undefined, start: serverStart(LARGE), screen },
      engine,
    )

    const views = engineViews(LARGE, screen)
    expect(frame?.overview.level).toBe(views.overview.level)
    expect(frame?.detail?.level).toBe(0)
    expect(frame?.detail?.drawn).toEqual(LARGE)
    expect(frame?.detail?.tiles.map(({ tile }) => tile)).toEqual(
      views.detail?.tiles,
    )
    expect(engine.render).toHaveBeenCalledTimes(1)
    expect(engine.render.mock.calls[0]?.[0].targets).toEqual(frameKeys(frame))
    expect([...(frame?.bitmaps.keys() ?? [])]).toEqual(frameKeys(frame))
  })

  it('draws only the whole picture small when it is as sharp as the screen shows it', async () => {
    const frame = await draw({
      plan: SERVER_PLAN,
      view: undefined,
      start: serverStart(LARGE),
      screen: screenOf(LARGE, 0.2),
    })

    expect(frame?.detail).toBeUndefined()
  })

  it('reads a layer’s image size once and its tiles when the engine asks', async () => {
    const read = pictures({ '/copy': { width: 20, height: 10 } })
    const engine = client()
    const layerPlan: BrowserRenderPlan = {
      ...CANVAS_PLAN,
      steps: [
        {
          stepId: 'layer',
          step: { kind: 'layer', path: '/copy', ...DEFAULT_LAYER_SETTINGS },
          version: PIXEL_LAYER_VERSION,
        },
      ],
    }

    await draw(
      {
        plan: layerPlan,
        view: undefined,
        start: { kind: StartSourceKind.Canvas },
      },
      engine,
      read,
    )

    expect(read.info).toHaveBeenCalledTimes(1)
    expect(read.tile).toHaveBeenCalledWith(
      '/copy',
      { level: 0, column: 0, row: 0 },
      expect.any(AbortSignal),
    )
    expect(engine.supplied).toEqual([
      new Map([
        [
          'image:/copy@0_0_0',
          { kind: PixelSourceKind.Bitmap, bitmap: read.tiles[0] },
        ],
      ]),
    ])
  })

  it('reuses the tiles the screen shows already and draws nothing when it has them all', async () => {
    const engine = client()
    const input: DrawInput = {
      plan: SERVER_PLAN,
      view: undefined,
      start: serverStart(LARGE),
      screen: screenOf(LARGE),
    }
    const shown = await draw(input, engine)

    const frame = await draw({ ...input, shown }, engine)

    expect(engine.render).toHaveBeenCalledTimes(1)
    expect(frame?.key).toBe(shown?.key)
    for (const [key, bitmap] of frame?.bitmaps ?? []) {
      expect(bitmap).toBe(shown?.bitmaps.get(key))
    }
  })

  it('says how long reading the sizes, planning and the render took, when asked', async () => {
    const engine = client()
    const timed = vi.fn()

    await drawEnginePicture(
      {
        plan: CANVAS_PLAN,
        view: undefined,
        start: { kind: StartSourceKind.Canvas },
      },
      engine,
      pictures().loader,
      new AbortController().signal,
      timed,
    )

    expect(timed).toHaveBeenCalledTimes(1)
    expect(timed).toHaveBeenCalledWith({
      sizesMs: expect.any(Number),
      planMs: expect.any(Number),
      render: RENDER_TIMING,
    })
  })

  it('times nothing for a draw that renders nothing, or when not asked', async () => {
    const engine = client()
    const input: DrawInput = {
      plan: CANVAS_PLAN,
      view: undefined,
      start: { kind: StartSourceKind.Canvas },
    }
    const shown = await draw(input, engine)
    expect(engine.render.mock.calls[0]?.[2]).toBeUndefined()
    const timed = vi.fn()

    await drawEnginePicture(
      { ...input, shown },
      engine,
      pictures().loader,
      new AbortController().signal,
      timed,
    )

    expect(engine.render).toHaveBeenCalledTimes(1)
    expect(timed).not.toHaveBeenCalled()
  })

  it('draws only the tiles newly on screen', async () => {
    const engine = client()
    const input: DrawInput = {
      plan: SERVER_PLAN,
      view: undefined,
      start: serverStart(LARGE),
    }
    const shown = await draw(input, engine)

    const frame = await draw(
      { ...input, shown, screen: screenOf(LARGE) },
      engine,
    )

    expect(engine.render.mock.calls[1]?.[0].targets).toEqual(
      frame?.detail?.tiles.map(({ key }) => key),
    )
    expect(frame?.bitmaps.get(frame?.key ?? '')).toBe(
      shown?.bitmaps.get(frame?.key ?? ''),
    )
  })

  it('draws nothing once it is no longer wanted while sizes are read', async () => {
    const engine = client()
    const leaving = new AbortController()
    const read = pictures({ '/x': { width: 40, height: 30 } })
    read.info.mockImplementationOnce(async () => {
      leaving.abort()
      return { width: 40, height: 30 }
    })

    const frame = await draw(
      {
        plan: plan({ kind: BrowserStartKind.Image, path: '/x' }),
        view: undefined,
        start: { kind: StartSourceKind.Tiled, picture: '/x', key: 'image:/x' },
      },
      engine,
      read,
      leaving.signal,
    )

    expect(frame).toBeUndefined()
    expect(engine.render).not.toHaveBeenCalled()
  })

  it('frees the tiles it drew for a picture no longer wanted, but not those the screen still shows', async () => {
    const engine = client()
    const input: DrawInput = {
      plan: SERVER_PLAN,
      view: undefined,
      start: serverStart(LARGE),
    }
    const shown = await draw(input, engine)
    const leaving = new AbortController()
    const render = engine.render.getMockImplementation()
    engine.render.mockImplementationOnce(async (request, supply) => {
      const frames = await render?.(request, supply)
      leaving.abort()
      return frames ?? new Map()
    })

    const frame = await draw(
      { ...input, shown, screen: screenOf(LARGE) },
      engine,
      pictures(),
      leaving.signal,
    )

    expect(frame).toBeUndefined()
    const [kept, ...drawn] = engine.drawn
    expect(kept?.closed).toBe(false)
    expect(drawn.length).toBeGreaterThan(0)
    for (const tile of drawn) expect(tile.closed).toBe(true)
  })

  it('frees the tiles it read when another could not be read', async () => {
    const read = pictures()
    const failing = new Error('The tile is gone.')
    const tile = read.tile.getMockImplementation()
    read.tile.mockImplementation(async (picture, address) => {
      if (address.column === 1) throw failing
      return (await tile?.(picture, address)) ?? new FakeFrame(1, 1)
    })

    await expect(
      draw(
        {
          plan: SERVER_PLAN,
          view: undefined,
          start: serverStart(LARGE),
          screen: screenOf(LARGE),
        },
        client(),
        read,
      ),
    ).rejects.toBe(failing)
    expect(read.tiles.length).toBeGreaterThan(0)
    for (const frame of read.tiles) expect(frame.closed).toBe(true)
  })

  it('refuses a start the plan cannot be drawn from', async () => {
    await expect(
      draw({
        plan: CANVAS_PLAN,
        view: undefined,
        start: serverStart({ width: 40, height: 30 }),
      }),
    ).rejects.toThrow('starts from a blank canvas')
  })
})
