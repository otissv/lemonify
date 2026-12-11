import { describe, expect, it, vi } from 'vitest'

import { StartSourceKind } from '@/features/documents/engine-drawing'
import type { DrawInput } from '@/features/documents/engine-drawing'
import { documentPictureUrl } from '@/features/documents/image-urls'
import { PictureLoader } from '@/features/documents/picture-loader'
import { DrawTo, drawOnScreen } from '@/features/documents/screen-drawing'
import type {
  ScreenDrawn,
  SurfaceUse,
} from '@/features/documents/screen-drawing'
import type { ScreenView } from '@/features/documents/screen-tiles'
import { tilesLayout } from '@/features/documents/surface-layout'
import { StepViewPart } from '@/features/overlay/step-view'
import { canvasOfSize } from '@/features/pipeline/canvas'
import type { PictureSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import type { ImageSupply } from '@/features/render-engine/render-engine-client'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import type { Surface } from '@/features/render-engine/surface'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'

const SERVER_KEY = 'a'.repeat(64)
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

const CANVAS_INPUT: DrawInput = {
  plan: plan({ kind: BrowserStartKind.Canvas, canvas: canvasOfSize(40, 30) }),
  view: undefined,
  start: { kind: StartSourceKind.Canvas },
}

/** A picture bigger than the window, at 100%, so the tiles on screen are drawn sharp over the whole picture small. */
function largeInput(
  screen: ScreenView,
  key = `server:${SERVER_KEY}`,
): DrawInput {
  return {
    plan: plan({
      kind: BrowserStartKind.Server,
      throughStepId: 'step-2',
      key: SERVER_KEY,
    }),
    view: undefined,
    start: {
      kind: StartSourceKind.Tiled,
      picture: documentPictureUrl('doc', SERVER_KEY),
      key,
      size: LARGE,
    },
    screen,
  }
}

function screenAt(x: number): ScreenView {
  return {
    viewport: { zoom: 1, x, y: 0.5 },
    frame: {
      viewWidth: 800,
      viewHeight: 600,
      pictureWidth: LARGE.width,
      pictureHeight: LARGE.height,
      pixelRatio: 1,
    },
  }
}

/** A render engine that draws each target as a fake frame, and shows a surface unless told it cannot. */
function client(shows = true) {
  const render = vi.fn(async (request: RenderRequest) => {
    const frames = new Map<string, ImageBitmap>()
    for (const target of request.targets) {
      frames.set(target, new FakeFrame(1, 1))
    }
    return frames
  })
  const show = vi.fn(
    async (_request: RenderRequest, _surface: Surface, _supply?: ImageSupply) =>
      shows,
  )
  return {
    start: vi.fn(),
    stop: vi.fn(),
    render,
    readPixels: vi.fn(),
    show,
    hide: vi.fn(),
  }
}

const LOADER = new PictureLoader({
  info: vi.fn(async () => LARGE),
  tile: vi.fn(async (): Promise<ImageBitmap> => new FakeFrame(1, 1)),
})

function draw(
  input: DrawInput,
  use: SurfaceUse,
  engine = client(),
  signal = new AbortController().signal,
): Promise<ScreenDrawn | undefined> {
  return drawOnScreen(input, use, engine, LOADER, signal)
}

/** The picture drawn as tiles, as the page first shows it. */
async function asTiles(
  input: DrawInput,
): Promise<Extract<ScreenDrawn, { to: typeof DrawTo.Tiles }>> {
  const drawn = await draw(input, { to: DrawTo.Tiles })
  if (drawn?.to !== DrawTo.Tiles) throw new Error('Not drawn as tiles.')
  return drawn
}

/** What the engine's canvas shows once a drawing put the picture's tiles on top on it. */
async function established(
  input: DrawInput,
): Promise<NonNullable<SurfaceUse['showing']>> {
  const drawn = await draw(input, { to: DrawTo.Surface })
  if (drawn?.to !== DrawTo.Surface) throw new Error('Not on the surface.')
  return { layout: drawn.layout, view: input.view, keys: drawn.keys }
}

describe('drawing a picture for the screen (decision 41 of the browser preview to-do)', () => {
  it('draws tiles, read back, while the engine’s canvas shows nothing of the picture, and says how the tiles on top are laid out', async () => {
    const engine = client()
    const drawn = await draw(CANVAS_INPUT, { to: DrawTo.Screen }, engine)

    expect(engine.show).not.toHaveBeenCalled()
    expect(engine.render).toHaveBeenCalledTimes(1)
    if (drawn?.to !== DrawTo.Tiles) throw new Error('Not drawn as tiles.')
    expect(drawn.layout).toEqual(tilesLayout(drawn.frame.overview))
  })

  it('lays the engine’s canvas over the sharp tiles on screen when there are any', async () => {
    const drawn = await asTiles(largeInput(screenAt(0.5)))
    if (drawn.frame.detail === undefined) throw new Error('No sharp tiles.')
    expect(drawn.layout).toEqual(tilesLayout(drawn.frame.detail))
  })

  it('draws the tiles on top on the engine’s canvas when told to, each at its place, reading nothing back', async () => {
    const engine = client()
    const input = largeInput(screenAt(0.5))
    const tiles = await asTiles(input)
    const drawn = await draw(input, { to: DrawTo.Surface }, engine)

    expect(engine.render).not.toHaveBeenCalled()
    expect(engine.show).toHaveBeenCalledTimes(1)
    const [request, surface] = engine.show.mock.calls[0] ?? []
    const detail = tiles.frame.detail?.tiles ?? []
    expect(request?.targets).toEqual(detail.map(({ key }) => key))
    expect(surface).toEqual({
      width: tiles.layout.area.width,
      height: tiles.layout.area.height,
      places: detail.map(({ key, area }) => ({
        key,
        left: area.left - tiles.layout.area.left,
        top: area.top - tiles.layout.area.top,
      })),
    })
    expect(drawn).toEqual({
      to: DrawTo.Surface,
      layout: tiles.layout,
      keys: new Set(detail.map(({ key }) => key)),
    })
  })

  it('draws on the engine’s canvas of its own accord once the canvas shows the picture laid out this way', async () => {
    const input = largeInput(screenAt(0.5))
    const showing = await established(input)
    const engine = client()
    const changed = largeInput(screenAt(0.5), 'server:changed')

    const drawn = await draw(changed, { to: DrawTo.Screen, showing }, engine)

    expect(drawn?.to).toBe(DrawTo.Surface)
    expect(engine.show).toHaveBeenCalledTimes(1)
    expect(engine.render).not.toHaveBeenCalled()
  })

  it('asks the engine for nothing when its canvas shows every tile already', async () => {
    const input = largeInput(screenAt(0.5))
    const showing = await established(input)
    const engine = client()

    const drawn = await draw(input, { to: DrawTo.Screen, showing }, engine)

    expect(engine.show).not.toHaveBeenCalled()
    expect(drawn).toEqual({
      to: DrawTo.Surface,
      layout: showing.layout,
      keys: showing.keys,
    })
  })

  it('draws tiles again when the view moved, so the canvas is laid out another way', async () => {
    const showing = await established(largeInput(screenAt(0.5)))
    const engine = client()

    const drawn = await draw(
      largeInput(screenAt(0.9)),
      { to: DrawTo.Screen, showing },
      engine,
    )

    expect(drawn?.to).toBe(DrawTo.Tiles)
    expect(drawn?.layout.key).not.toBe(showing.layout.key)
    expect(engine.show).not.toHaveBeenCalled()
  })

  it('draws tiles again when the canvas shows another step picture', async () => {
    const input = largeInput(screenAt(0.5))
    const showing = await established(input)
    const engine = client()

    const drawn = await draw(
      { ...input, view: { stepId: 'step', part: StepViewPart.Output } },
      { to: DrawTo.Screen, showing },
      engine,
    )

    expect(drawn?.to).toBe(DrawTo.Tiles)
  })

  it('renders every tile of a layout the canvas is not laid out in, whatever it shows now', async () => {
    const showing = await established(largeInput(screenAt(0.5)))
    const engine = client()
    const moved = largeInput(screenAt(0.9))
    const tiles = await asTiles(moved)

    await draw(moved, { to: DrawTo.Surface, showing }, engine)

    expect(engine.show.mock.calls[0]?.[0].targets).toEqual(
      tiles.frame.detail?.tiles.map(({ key }) => key),
    )
  })

  it('draws tiles when told to, though the canvas shows the picture', async () => {
    const input = largeInput(screenAt(0.5))
    const showing = await established(input)
    const engine = client()

    const drawn = await draw(input, { to: DrawTo.Tiles, showing }, engine)

    expect(drawn?.to).toBe(DrawTo.Tiles)
    expect(engine.show).not.toHaveBeenCalled()
  })

  it('says the layout it could not show when the engine shows nothing', async () => {
    const input = largeInput(screenAt(0.5))
    const tiles = await asTiles(input)

    const drawn = await draw(input, { to: DrawTo.Surface }, client(false))

    expect(drawn).toEqual({ to: undefined, layout: tiles.layout })
  })

  it('gives nothing once the picture is no longer wanted', async () => {
    const dropped = new AbortController()
    const engine = client()
    engine.show.mockImplementationOnce(async () => {
      dropped.abort()
      return true
    })

    expect(
      await draw(
        largeInput(screenAt(0.5)),
        { to: DrawTo.Surface },
        engine,
        dropped.signal,
      ),
    ).toBeUndefined()
  })
})
