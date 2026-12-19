import { PreviewStatus } from '@/features/documents/document-render'
import type {
  EngineFrame,
  FrameTiles,
  ServerPicture,
} from '@/features/documents/document-render'
import type { DrawTiming } from '@/features/documents/draw-timings'
import type { PictureAddress } from '@/features/documents/image-urls'
import { maskImagesOf } from '@/features/documents/mask-image-loader'
import type { PictureLoader } from '@/features/documents/picture-loader'
import type { Lut } from '@/features/luts/lut'
import { readLuts } from '@/features/luts/lut-loader'
import type { MaskPixels } from '@/features/masks/mask-coverage'
import { engineViews } from '@/features/documents/screen-tiles'
import type { EngineViews, ScreenView } from '@/features/documents/screen-tiles'
import type { StepView } from '@/features/overlay/step-view'
import type { PictureSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import {
  StartPictureKind,
  combinedRequest,
  enginePicture,
  engineRender,
  planImagePaths,
  planLutPaths,
  planMaskImagePaths,
} from '@/features/pipeline/plan/render-request'
import type {
  EngineRender,
  LoadedStart,
} from '@/features/pipeline/plan/render-request'
import { tileOfKey } from '@/features/render-engine/pictures/tiled-image'
import type { TiledImageSource } from '@/features/render-engine/pictures/tiled-image'
import type {
  ImageSupply,
  RenderEngineClient,
  RenderTiming,
} from '@/features/render-engine/render-engine-client'
import type { LeveledPicture } from '@/features/render-engine/pictures/level-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type { PixelSource } from '@/features/render-engine/renderer'

const SERVER_PICTURE_FAILED = 'The picture could not be made.'

/** Where the engine picture starts, as the browser gets it. */
export const StartSourceKind = {
  /** The plan's blank canvas: nothing to fetch. */
  Canvas: 'canvas',
  /** A picture kept as tiles, read a tile at a time. */
  Tiled: 'tiled',
} as const

export type StartSource =
  | { kind: typeof StartSourceKind.Canvas }
  | {
      kind: typeof StartSourceKind.Tiled
      /** The address its size and tiles are read under. */
      picture: string
      /** The name the engine keeps its tiles under, by what it shows. */
      key: string
      /** Its size, when the browser knows it already; else it is read. */
      size?: PictureSize
    }

/** The key an image a plan draws from is kept under by the engine: by where it is read, since a preview copy's address names its content. */
export function imageKey(path: string): string {
  return `image:${path}`
}

/**
 * What the engine picture of a plan starts from: the blank canvas, an AI
 * result's preview copy, or the server's last picture through the step the
 * plan starts after, even one made before the latest change, which stays on
 * screen until the next is made (decision 5). Undefined while the server has
 * no picture through that step.
 */
export function startSourceOf(
  pictureUrl: PictureAddress,
  plan: BrowserRenderPlan,
  server: ServerPicture | undefined,
): StartSource | undefined {
  const { start } = plan
  switch (start.kind) {
    case BrowserStartKind.Canvas:
      return { kind: StartSourceKind.Canvas }
    case BrowserStartKind.Image:
      return {
        kind: StartSourceKind.Tiled,
        picture: start.path,
        key: imageKey(start.path),
      }
    case BrowserStartKind.Server: {
      if (server?.throughStepId !== start.throughStepId) return undefined
      const { key, size } = server
      if (key === undefined || size === undefined) return undefined
      return {
        kind: StartSourceKind.Tiled,
        picture: pictureUrl(key),
        key: serverPictureKey(key),
        size,
      }
    }
  }
}

export interface EngineStatus {
  status: PreviewStatus
  error?: string
}

/** Whether the picture is up to date: it is rendering while the server's part is not the one the plan needs (decision 5). */
export function engineStatusOf(
  plan: BrowserRenderPlan,
  server: ServerPicture | undefined,
): EngineStatus {
  const { start } = plan
  if (start.kind !== BrowserStartKind.Server)
    return { status: PreviewStatus.Ready }
  if (server?.status === PreviewStatus.Failed) {
    return {
      status: PreviewStatus.Failed,
      error: server.error ?? SERVER_PICTURE_FAILED,
    }
  }
  const current =
    server?.status === PreviewStatus.Ready &&
    server.throughStepId === start.throughStepId &&
    server.key === start.key
  return { status: current ? PreviewStatus.Ready : PreviewStatus.Rendering }
}

export interface DrawInput {
  plan: BrowserRenderPlan
  view: StepView | undefined
  start: StartSource
  /** How the canvas shows the picture, once its window is measured. */
  screen?: ScreenView
  /** The frame on screen, whose tiles are kept rather than drawn again. */
  shown?: EngineFrame
}

/** What the drawing reads from: the start and the images its steps draw from, each by its size, and where each image's tiles are read. */
export interface Reading {
  start: LoadedStart
  images: Map<string, TiledImageSource>
  /** The address of each image's tiles, by the key the engine keeps them under. */
  pictures: Map<string, string>
  /** The library images the plan's masks read, decoded, by where they are read (masks decision 23). */
  maskImages: Map<string, MaskPixels>
  /** The LUTs the plan's steps look colours up in, by where they are read. */
  luts: ReadonlyMap<string, Lut>
}

async function sizeOf(
  picture: string,
  known: PictureSize | undefined,
  pictures: PictureLoader,
  signal: AbortSignal,
): Promise<PictureSize> {
  return known ?? pictures.size(picture, signal)
}

async function describeAll(
  input: DrawInput,
  pictures: PictureLoader,
  signal: AbortSignal,
): Promise<Reading> {
  const paths = planImagePaths(input.plan)
  const maskPaths = planMaskImagePaths(input.plan)
  const { start } = input
  const lutReads = readLuts(planLutPaths(input.plan), signal)
  const maskReads = Promise.all(
    maskPaths.map((path) => maskImagesOf(pictures).pixels(path, signal)),
  )
  const [startSize, ...sizes] = await Promise.all([
    start.kind === StartSourceKind.Tiled
      ? sizeOf(start.picture, start.size, pictures, signal)
      : undefined,
    ...paths.map((path) => pictures.size(path, signal)),
  ])
  const reading: Reading = {
    start: { kind: StartPictureKind.Canvas },
    images: new Map(),
    pictures: new Map(),
    maskImages: new Map(),
    luts: await lutReads,
  }
  for (const [index, pixels] of (await maskReads).entries()) {
    const path = maskPaths[index]
    if (path !== undefined) reading.maskImages.set(path, pixels)
  }
  for (const [index, path] of paths.entries()) {
    const size = sizes[index]
    if (size === undefined) continue
    reading.images.set(path, { key: imageKey(path), size })
    reading.pictures.set(imageKey(path), path)
  }
  if (start.kind === StartSourceKind.Tiled && startSize !== undefined) {
    reading.start = {
      kind: StartPictureKind.Image,
      image: { key: start.key, size: startSize },
    }
    reading.pictures.set(start.key, start.picture)
  }
  return reading
}

/** The key the engine keeps the tiles of the server's picture with this render key under. */
export function serverPictureKey(key: string): string {
  return `server:${key}`
}

function closeSources(sources: Iterable<PixelSource>): void {
  for (const source of sources) {
    if (source.kind === PixelSourceKind.Bitmap) source.bitmap.close()
  }
}

/** Gives the engine the tiles it asks for, read at once from the address of each picture by the key the engine keeps it under; when one cannot be read, those that were are freed. */
export function supplyFrom(
  addresses: ReadonlyMap<string, string>,
  pictures: PictureLoader,
  signal: AbortSignal,
): ImageSupply {
  return async (keys) => {
    const reads: Array<Promise<[string, PixelSource]>> = []
    for (const key of keys) {
      const named = tileOfKey(key)
      const picture =
        named === undefined ? undefined : addresses.get(named.imageKey)
      if (named === undefined || picture === undefined) continue
      reads.push(
        pictures
          .tile(picture, named.tile, signal)
          .then((bitmap) => [key, { kind: PixelSourceKind.Bitmap, bitmap }]),
      )
    }
    const settled = await Promise.allSettled(reads)
    const sources = new Map<string, PixelSource>()
    let failure: { reason: unknown } | undefined
    for (const result of settled) {
      if (result.status === 'fulfilled') sources.set(...result.value)
      else failure ??= { reason: result.reason }
    }
    if (failure === undefined) return sources
    closeSources(sources.values())
    throw failure.reason
  }
}

function frameTiles(render: EngineRender): FrameTiles {
  return { level: render.level, drawn: render.drawn, tiles: render.tiles }
}

export function closeAll(bitmaps: Iterable<ImageBitmap>): void {
  for (const bitmap of bitmaps) bitmap.close()
}

/** The frame of every tile of the renders: those the screen shows already, and those just drawn. */
function bitmapsOf(
  renders: ReadonlyArray<EngineRender>,
  shown: EngineFrame | undefined,
  drawn: ReadonlyMap<string, ImageBitmap>,
): Map<string, ImageBitmap> {
  const bitmaps = new Map<string, ImageBitmap>()
  for (const { tiles } of renders) {
    for (const { key } of tiles) {
      const bitmap = drawn.get(key) ?? shown?.bitmaps.get(key)
      if (bitmap === undefined) {
        throw new RenderPlanError(
          `The engine drew no frame of the tile ${key}.`,
        )
      }
      bitmaps.set(key, bitmap)
    }
  }
  return bitmaps
}

function frameOf(
  input: DrawInput,
  overview: EngineRender,
  detail: EngineRender | undefined,
  drawn: ReadonlyMap<string, ImageBitmap>,
): EngineFrame {
  const [first] = overview.tiles
  if (first === undefined) {
    throw new RenderPlanError('The picture has no overview tile.')
  }
  const renders = detail === undefined ? [overview] : [overview, detail]
  return {
    key: first.key,
    size: overview.size,
    overview: frameTiles(overview),
    ...(detail === undefined ? {} : { detail: frameTiles(detail) }),
    bitmaps: bitmapsOf(renders, input.shown, drawn),
    ...(input.view === undefined ? {} : { view: input.view }),
  }
}

/** A picture read and planned, ready to be drawn for the screen. */
export interface Planned {
  reading: Reading
  picture: LeveledPicture
  views: EngineViews
  /** When reading began, the sizes were read, and the picture was planned. */
  began: number
  sized: number
}

/** Reads the sizes a plan draws from and plans its picture and the views of it the screen shows; undefined once `signal` says it is no longer wanted. */
export async function planned(
  input: DrawInput,
  pictures: PictureLoader,
  signal: AbortSignal,
): Promise<Planned | undefined> {
  const began = performance.now()
  const reading = await describeAll(input, pictures, signal)
  if (signal.aborted) return undefined
  const sized = performance.now()
  const picture = enginePicture(
    input.plan,
    reading.start,
    reading.images,
    reading.maskImages,
    reading.luts,
  )
  const views = engineViews(picture.size, input.screen)
  return { reading, picture, views, began, sized }
}

/** Tells `timed` how long a drawing took, once the engine says how long its render did. */
export function renderTimed(
  { began, sized }: Planned,
  timed: ((timing: DrawTiming) => void) | undefined,
): ((render: RenderTiming) => void) | undefined {
  if (timed === undefined) return undefined
  const done = performance.now()
  return (render) => {
    timed({ sizesMs: sized - began, planMs: done - sized, render })
  }
}

/** Draws the planned picture as a frame of tiles: the whole picture small and the tiles on screen, those the shown frame has kept. */
export async function drawTiles(
  input: DrawInput,
  plan: Planned,
  client: RenderEngineClient,
  pictures: PictureLoader,
  signal: AbortSignal,
  timed?: (timing: DrawTiming) => void,
): Promise<EngineFrame | undefined> {
  const { picture, views, reading } = plan
  const kept = new Set(input.shown?.bitmaps.keys())
  const overview = engineRender(picture, views.overview, kept)
  const detail =
    views.detail === undefined
      ? undefined
      : engineRender(picture, views.detail, kept)
  const request = combinedRequest(
    detail === undefined ? [overview] : [overview, detail],
  )
  const drawn =
    request === undefined
      ? new Map<string, ImageBitmap>()
      : await client.render(
          request,
          supplyFrom(reading.pictures, pictures, signal),
          renderTimed(plan, timed),
        )
  if (signal.aborted) {
    closeAll(drawn.values())
    return undefined
  }
  try {
    return frameOf(input, overview, detail, drawn)
  } catch (error) {
    closeAll(drawn.values())
    throw error
  }
}

/**
 * Draws a plan with the browser engine (sections 4 and 5.1 of the browser
 * preview to-do): learns the size of what it starts from and of every image
 * its steps draw from, then has the engine draw the whole picture small and
 * the tiles on screen as sharp as the zoom needs (decisions 27 and 28), in
 * one render. Tiles the shown frame has already are kept, not drawn again,
 * and tiles of the images are read only when the engine asks for them. Gives
 * undefined, having freed what it drew, when `signal` says the picture is no
 * longer wanted. `timed` is told how long reading the sizes, planning and the
 * render took, when the engine rendered anything.
 */
export async function drawEnginePicture(
  input: DrawInput,
  client: RenderEngineClient,
  pictures: PictureLoader,
  signal: AbortSignal,
  timed?: (timing: DrawTiming) => void,
): Promise<EngineFrame | undefined> {
  const plan = await planned(input, pictures, signal)
  if (plan === undefined) return undefined
  return drawTiles(input, plan, client, pictures, signal, timed)
}
