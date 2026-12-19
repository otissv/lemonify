import { describe, expect, it, vi } from 'vitest'

import { ThumbnailFrom } from '@/features/documents/document-render'
import type {
  EngineThumbnail,
  ThumbnailTiles,
} from '@/features/documents/document-render'
import { planThumbnails } from '@/features/documents/engine-thumbnails'
import type { PlannedThumbnail } from '@/features/documents/engine-thumbnails'
import { documentPictureUrl } from '@/features/documents/image-urls'
import { PictureLoader } from '@/features/documents/picture-loader'
import { drawThumbnails } from '@/features/documents/thumbnail-drawing'
import { canvasOfSize } from '@/features/pipeline/canvas'
import type { PictureSize } from '@/features/pipeline/canvas'
import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import type { ImageSupply } from '@/features/render-engine/render-engine-client'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { FakeFrame } from '@/features/render-engine/testing/fake-renderer'
import type { TileAddress } from '@/lib/images/tile-pyramid'

const DOCUMENT = 'doc'
const PICTURES = (key: string): string => documentPictureUrl(DOCUMENT, key)
const SIZE: PictureSize = { width: 4000, height: 3000 }

const LOOKUPS: PlanLookups = {
  aiResultPath: async () => undefined,
  source: async () => undefined,
  used: async () => undefined,
  painting: async () => undefined,
  lut: async () => undefined,
  depth: async () => undefined,
}

function plannedOf(...steps: PipelineStep[]): Promise<PlannedThumbnail[]> {
  return planThumbnails(
    createPipeline(canvasOfSize(SIZE.width, SIZE.height), steps),
    LOOKUPS,
  )
}

function imageKeys(request: RenderRequest): string[] {
  const keys: string[] = []
  for (const node of request.nodes) {
    if (node.kind === RenderNodeKind.Image && node.source === undefined)
      keys.push(node.key)
  }
  return keys
}

/** A render engine that keeps no images and draws each target as a fake frame, asking for the tiles it needs. */
function client() {
  const drawn: FakeFrame[] = []
  const supplied: string[][] = []
  const render = vi.fn(async (request: RenderRequest, supply?: ImageSupply) => {
    const keys = imageKeys(request)
    if (keys.length > 0 && supply !== undefined) {
      supplied.push(keys)
      await supply(keys)
    }
    const frames = new Map<string, ImageBitmap>()
    for (const target of request.targets) {
      const frame = new FakeFrame(1, 1)
      drawn.push(frame)
      frames.set(target, frame)
    }
    return frames
  })
  return {
    engine: {
      start: vi.fn(),
      stop: vi.fn(),
      render,
      readPixels: vi.fn(),
      show: vi.fn(),
      hide: vi.fn(),
    },
    render,
    drawn,
    supplied,
  }
}

function pictures() {
  const info = vi.fn(async (): Promise<PictureSize> => {
    throw new Error('Every size is known.')
  })
  const tile = vi.fn(
    async (_picture: string, _tile: TileAddress): Promise<ImageBitmap> =>
      new FakeFrame(1, 1),
  )
  return { loader: new PictureLoader({ info, tile }), info, tile }
}

/** Object URLs as the test names them, counting those made. */
function urls() {
  let made = 0
  const toUrl = vi.fn(async (): Promise<string> => {
    made += 1
    return `blob:thumbnail-${made}`
  })
  return { toUrl }
}

function signal(): AbortSignal {
  return new AbortController().signal
}

describe('drawing the small pictures of a document’s steps with the engine (decisions 12 and 36 of the browser preview to-do)', () => {
  it('draws every picture the engine draws in one render, each as an object URL, freeing the frames', async () => {
    const flip = createSharpStep('flip')
    const flop = createSharpStep('flop')
    const planned = await plannedOf(flip, flop)
    const engine = client()
    const { toUrl } = urls()

    const drawn = await drawThumbnails(
      { pictureUrl: PICTURES, planned, tiles: [] },
      engine.engine,
      pictures().loader,
      toUrl,
      signal(),
    )

    expect(engine.render).toHaveBeenCalledTimes(1)
    expect(engine.render.mock.calls[0]?.[0].targets).toHaveLength(2)
    expect(drawn).toEqual([
      {
        stepId: flip.id,
        from: ThumbnailFrom.Engine,
        picture: {
          key: expect.any(String),
          url: 'blob:thumbnail-1',
          size: SIZE,
        },
      },
      {
        stepId: flop.id,
        from: ThumbnailFrom.Engine,
        picture: {
          key: expect.any(String),
          url: 'blob:thumbnail-2',
          size: SIZE,
        },
      },
    ])
    expect(engine.drawn.every(({ closed }) => closed)).toBe(true)
  })

  it('keeps a picture it drew already, drawing only the rest', async () => {
    const flip = createSharpStep('flip')
    const first = await plannedOf(flip)
    const engine = client()
    const { toUrl } = urls()
    const loader = pictures().loader
    const shown = await drawThumbnails(
      { pictureUrl: PICTURES, planned: first, tiles: [] },
      engine.engine,
      loader,
      toUrl,
      signal(),
    )

    const flop = createSharpStep('flop')
    const again = await drawThumbnails(
      {
        pictureUrl: PICTURES,
        planned: await plannedOf(flip, flop),
        tiles: [],
        shown,
      },
      engine.engine,
      loader,
      toUrl,
      signal(),
    )

    expect(engine.render).toHaveBeenCalledTimes(2)
    expect(engine.render.mock.calls[1]?.[0].targets).toHaveLength(1)
    expect(again?.[0]?.picture).toEqual(shown?.[0]?.picture)
    expect(again?.[1]?.picture?.url).toBe('blob:thumbnail-2')
  })

  it('draws nothing when every picture it draws is shown already', async () => {
    const planned = await plannedOf(createSharpStep('flip'))
    const engine = client()
    const { toUrl } = urls()
    const loader = pictures().loader
    const shown = await drawThumbnails(
      { pictureUrl: PICTURES, planned, tiles: [] },
      engine.engine,
      loader,
      toUrl,
      signal(),
    )

    const again = await drawThumbnails(
      { pictureUrl: PICTURES, planned, tiles: [], shown },
      engine.engine,
      loader,
      toUrl,
      signal(),
    )

    expect(engine.render).toHaveBeenCalledTimes(1)
    expect(again).toEqual(shown)
  })

  it('leaves the pictures of server-only steps and of steps with nothing to show to others, with no picture', async () => {
    const median = createSharpStep('median')
    const off = { ...createSharpStep('flip'), enabled: false }
    const planned = await plannedOf(median, off)
    const engine = client()

    const drawn = await drawThumbnails(
      { pictureUrl: PICTURES, planned, tiles: [] },
      engine.engine,
      pictures().loader,
      urls().toUrl,
      signal(),
    )

    expect(drawn).toEqual([
      { stepId: median.id, from: ThumbnailFrom.Server },
      { stepId: off.id, from: ThumbnailFrom.None },
    ])
    expect(engine.render).not.toHaveBeenCalled()
  })

  it('waits for the server’s picture as tiles, keeping the last picture meanwhile, and draws on it when it comes (decision 36)', async () => {
    const median = createSharpStep('median')
    const flip = createSharpStep('flip')
    const planned = await plannedOf(median, flip)
    const after = planned[1]
    if (after?.from !== ThumbnailFrom.Engine) throw new Error('not drawn')
    if (after.plan.start.kind !== BrowserStartKind.Server)
      throw new Error('not on the server picture')
    const engine = client()
    const read = pictures()
    const { toUrl } = urls()
    const last: EngineThumbnail[] = [
      {
        stepId: flip.id,
        from: ThumbnailFrom.Engine,
        picture: { key: 'old', url: 'blob:old', size: SIZE },
      },
    ]

    const waiting = await drawThumbnails(
      { pictureUrl: PICTURES, planned, tiles: [], shown: last },
      engine.engine,
      read.loader,
      toUrl,
      signal(),
    )
    const tiles: ThumbnailTiles[] = [
      { stepId: median.id, key: after.plan.start.key, size: SIZE },
    ]
    const drawn = await drawThumbnails(
      { pictureUrl: PICTURES, planned, tiles, shown: waiting },
      engine.engine,
      read.loader,
      toUrl,
      signal(),
    )

    expect(waiting?.[1]).toEqual(last[0])
    expect(drawn?.[1]?.picture?.url).toBe('blob:thumbnail-1')
    expect(engine.render).toHaveBeenCalledTimes(1)
    expect(read.info).not.toHaveBeenCalled()
    expect(read.tile).toHaveBeenCalled()
    for (const [picture] of read.tile.mock.calls) {
      expect(picture).toBe(documentPictureUrl(DOCUMENT, after.plan.start.key))
    }
  })

  it('does not draw on a server picture of another state of the document', async () => {
    const median = createSharpStep('median')
    const flip = createSharpStep('flip')
    const planned = await plannedOf(median, flip)
    const engine = client()

    const drawn = await drawThumbnails(
      {
        pictureUrl: PICTURES,
        planned,
        tiles: [{ stepId: median.id, key: 'f'.repeat(64), size: SIZE }],
      },
      engine.engine,
      pictures().loader,
      urls().toUrl,
      signal(),
    )

    expect(drawn?.[1]).toEqual({ stepId: flip.id, from: ThumbnailFrom.Engine })
    expect(engine.render).not.toHaveBeenCalled()
  })

  it('leaves a picture the engine cannot draw without one, drawing the others', async () => {
    const flip = createSharpStep('flip')
    const planned = await plannedOf(flip, createSharpStep('flop'))
    const broken = planned.map((thumbnail, index) =>
      index === 0 && thumbnail.from === ThumbnailFrom.Engine
        ? {
            ...thumbnail,
            plan: {
              ...thumbnail.plan,
              steps: thumbnail.plan.steps.map((step) => ({
                ...step,
                version: {
                  draw: () => {
                    throw new RenderPlanError('cannot draw')
                  },
                },
              })),
            },
          }
        : thumbnail,
    )
    const engine = client()

    const drawn = await drawThumbnails(
      { pictureUrl: PICTURES, planned: broken, tiles: [] },
      engine.engine,
      pictures().loader,
      urls().toUrl,
      signal(),
    )

    expect(drawn?.[0]).toEqual({ stepId: flip.id, from: ThumbnailFrom.Engine })
    expect(drawn?.[1]?.picture?.url).toBe('blob:thumbnail-1')
  })

  it('gives nothing, freeing what it drew and made, when the pictures are no longer wanted', async () => {
    const planned = await plannedOf(createSharpStep('flip'))
    const engine = client()
    const controller = new AbortController()
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const toUrl = vi.fn(async (): Promise<string> => {
      controller.abort()
      return 'blob:late'
    })

    const drawn = await drawThumbnails(
      { pictureUrl: PICTURES, planned, tiles: [] },
      engine.engine,
      pictures().loader,
      toUrl,
      controller.signal,
    )

    expect(drawn).toBeUndefined()
    expect(engine.drawn.every(({ closed }) => closed)).toBe(true)
    expect(revoke).toHaveBeenCalledWith('blob:late')
    revoke.mockRestore()
  })

  it('makes no URL of a picture drawn after it was no longer wanted', async () => {
    const planned = await plannedOf(createSharpStep('flip'))
    const engine = client()
    const controller = new AbortController()
    engine.render.mockImplementationOnce(async (request: RenderRequest) => {
      controller.abort()
      const frames = new Map<string, ImageBitmap>()
      for (const target of request.targets) {
        const frame = new FakeFrame(1, 1)
        engine.drawn.push(frame)
        frames.set(target, frame)
      }
      return frames
    })
    const { toUrl } = urls()

    const drawn = await drawThumbnails(
      { pictureUrl: PICTURES, planned, tiles: [] },
      engine.engine,
      pictures().loader,
      toUrl,
      controller.signal,
    )

    expect(drawn).toBeUndefined()
    expect(toUrl).not.toHaveBeenCalled()
    expect(engine.drawn.every(({ closed }) => closed)).toBe(true)
  })

  it('frees the frames and the URLs made when one cannot be made', async () => {
    const planned = await plannedOf(
      createSharpStep('flip'),
      createSharpStep('flop'),
    )
    const engine = client()
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    const toUrl = vi
      .fn<(bitmap: ImageBitmap) => Promise<string>>()
      .mockResolvedValueOnce('blob:first')
      .mockRejectedValueOnce(new Error('no canvas'))

    await expect(
      drawThumbnails(
        { pictureUrl: PICTURES, planned, tiles: [] },
        engine.engine,
        pictures().loader,
        toUrl,
        signal(),
      ),
    ).rejects.toThrow('no canvas')
    expect(engine.drawn.every(({ closed }) => closed)).toBe(true)
    expect(revoke).toHaveBeenCalledWith('blob:first')
    revoke.mockRestore()
  })
})
