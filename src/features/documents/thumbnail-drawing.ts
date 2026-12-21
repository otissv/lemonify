import { ThumbnailFrom } from '@/features/documents/document-render'
import type {
  DrawnThumbnail,
  EngineThumbnail,
  ThumbnailId,
  ThumbnailTiles,
} from '@/features/documents/document-render'
import {
  closeAll,
  imageKey,
  serverPictureKey,
  supplyFrom,
} from '@/features/documents/engine-drawing'
import type { PlannedThumbnail } from '@/features/documents/engine-thumbnails'
import type { PictureAddress } from '@/features/documents/image-urls'
import { maskImagesOf } from '@/features/documents/mask-image-loader'
import type { PictureLoader } from '@/features/documents/picture-loader'
import type { Lut } from '@/features/luts/lut'
import { readLuts } from '@/features/luts/lut-loader'
import type { MaskPixels } from '@/features/masks/mask-coverage'
import type { PictureSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import {
  StartPictureKind,
  combinedRequest,
  enginePicture,
  planImagePaths,
  planLutPaths,
  planMaskImagePaths,
  thumbnailRender,
} from '@/features/pipeline/plan/render-request'
import type {
  LoadedStart,
  ThumbnailRender,
} from '@/features/pipeline/plan/render-request'
import type { TiledImageSource } from '@/features/render-engine/pictures/tiled-image'
import type { RenderEngineClient } from '@/features/render-engine/render-engine-client'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'

/** Makes an object URL of a frame the engine drew; the caller revokes it. */
export type BitmapUrl = (bitmap: ImageBitmap) => Promise<string>

export interface ThumbnailDrawInput {
  /** Where the server's pictures the small pictures start on are read. */
  pictureUrl: PictureAddress
  planned: ReadonlyArray<PlannedThumbnail>
  /** The server's pictures as tiles the engine may start from: those its thumbnail job kept, and the canvas's. */
  tiles: ReadonlyArray<ThumbnailTiles>
  /** The small pictures shown now, whose pictures are kept rather than drawn again. */
  shown?: ReadonlyArray<EngineThumbnail>
}

/** A picture read as tiles: where, and the key the engine keeps it under. */
interface TiledStart {
  picture: string
  key: string
  size?: PictureSize
}

/** Where a plan starts: the blank canvas, a picture read as tiles, or undefined while the server has not made the one it starts from. */
type Start = { canvas: true } | { canvas: false; tiled: TiledStart }

function startOf(
  pictureUrl: PictureAddress,
  plan: BrowserRenderPlan,
  tiles: ReadonlyArray<ThumbnailTiles>,
): Start | undefined {
  const { start } = plan
  switch (start.kind) {
    case BrowserStartKind.Canvas:
      return { canvas: true }
    case BrowserStartKind.Image:
      return {
        canvas: false,
        tiled: { picture: start.path, key: imageKey(start.path) },
      }
    case BrowserStartKind.Server: {
      const made = tiles.find(
        ({ stepId, key }) =>
          stepId === start.throughStepId && key === start.key,
      )
      if (made === undefined) return undefined
      return {
        canvas: false,
        tiled: {
          picture: pictureUrl(made.key),
          key: serverPictureKey(made.key),
          size: made.size,
        },
      }
    }
  }
}

function sameId(a: ThumbnailId, b: ThumbnailId): boolean {
  return a.stepId === b.stepId && a.before === b.before
}

function idOf({ stepId, before }: ThumbnailId): ThumbnailId {
  return before === undefined ? { stepId } : { stepId, before }
}

/** A small picture waiting to be drawn: its plan and where it starts. */
interface Drawable {
  id: ThumbnailId
  plan: BrowserRenderPlan
  start: Start
}

/** The size and address of every picture the drawable plans read, each read once. */
interface Reading {
  sizes: Map<string, PictureSize>
  /** The address of each picture by the key the engine keeps it under. */
  addresses: Map<string, string>
  /** The library images the plans' masks read, decoded, by where they are read (masks decision 23). */
  maskImages: Map<string, MaskPixels>
  /** The LUTs the plans' steps look colours up in, by where they are read. */
  luts: ReadonlyMap<string, Lut>
}

async function readAll(
  drawables: ReadonlyArray<Drawable>,
  pictures: PictureLoader,
  signal: AbortSignal,
): Promise<Reading> {
  const known = new Map<string, PictureSize | undefined>()
  const addresses = new Map<string, string>()
  for (const { plan, start } of drawables) {
    if (!start.canvas) {
      const { picture, key, size } = start.tiled
      if (size !== undefined || !known.has(picture)) known.set(picture, size)
      addresses.set(key, picture)
    }
    for (const path of planImagePaths(plan)) {
      if (!known.has(path)) known.set(path, undefined)
      addresses.set(imageKey(path), path)
    }
  }
  const maskPaths = new Set<string>()
  for (const { plan } of drawables)
    for (const path of planMaskImagePaths(plan)) maskPaths.add(path)
  const lutPaths = new Set<string>()
  for (const { plan } of drawables)
    for (const path of planLutPaths(plan)) lutPaths.add(path)
  const lutReads = readLuts([...lutPaths], signal)
  const maskReads = Promise.all(
    [...maskPaths].map(
      async (path): Promise<[string, MaskPixels]> => [
        path,
        await maskImagesOf(pictures).pixels(path, signal),
      ],
    ),
  )
  const entries = [...known.entries()]
  const sizes = await Promise.all(
    entries.map(([picture, size]) => size ?? pictures.size(picture, signal)),
  )
  const read = new Map<string, PictureSize>()
  for (const [index, [picture]] of entries.entries()) {
    const size = sizes[index]
    if (size !== undefined) read.set(picture, size)
  }
  return {
    sizes: read,
    addresses,
    maskImages: new Map(await maskReads),
    luts: await lutReads,
  }
}

function tiledSource(
  picture: string,
  key: string,
  sizes: ReadonlyMap<string, PictureSize>,
): TiledImageSource {
  const size = sizes.get(picture)
  if (size === undefined) {
    throw new Error(`The size of ${picture} was not read.`)
  }
  return { key, size }
}

/** The render of a small picture, or undefined when the engine cannot draw it, so one picture that cannot be drawn does not take the others with it. */
function renderOf(
  drawable: Drawable,
  reading: Reading,
): ThumbnailRender | undefined {
  try {
    return planRender(drawable, reading)
  } catch (error) {
    if (error instanceof RenderPlanError) return undefined
    throw error
  }
}

function planRender(drawable: Drawable, reading: Reading): ThumbnailRender {
  const { plan, start } = drawable
  const images = new Map<string, TiledImageSource>()
  for (const path of planImagePaths(plan)) {
    images.set(path, tiledSource(path, imageKey(path), reading.sizes))
  }
  const loaded: LoadedStart = start.canvas
    ? { kind: StartPictureKind.Canvas }
    : {
        kind: StartPictureKind.Image,
        image: tiledSource(start.tiled.picture, start.tiled.key, reading.sizes),
      }
  return thumbnailRender(
    enginePicture(plan, loaded, images, reading.maskImages, reading.luts),
  )
}

function revokeAll(urls: Iterable<string>): void {
  for (const url of urls) URL.revokeObjectURL(url)
}

/** An object URL of each frame, by its key, the frames closed; on a failure, or when `signal` says they are no longer wanted, the URLs made are revoked. */
async function urlsOf(
  drawn: ReadonlyMap<string, ImageBitmap>,
  toUrl: BitmapUrl,
  signal: AbortSignal,
): Promise<Map<string, string> | undefined> {
  const urls = new Map<string, string>()
  try {
    for (const [key, bitmap] of drawn) urls.set(key, await toUrl(bitmap))
  } catch (error) {
    revokeAll(urls.values())
    throw error
  } finally {
    closeAll(drawn.values())
  }
  if (!signal.aborted) return urls
  revokeAll(urls.values())
  return undefined
}

/** The pictures shown now, by key, kept rather than drawn again. */
function shownPictures(
  shown: ReadonlyArray<EngineThumbnail> | undefined,
): Map<string, DrawnThumbnail> {
  const pictures = new Map<string, DrawnThumbnail>()
  for (const { picture } of shown ?? []) {
    if (picture !== undefined) pictures.set(picture.key, picture)
  }
  return pictures
}

/** Each planned picture the engine draws and can start on now, the rest by who draws them. */
function sortPlanned(input: ThumbnailDrawInput): {
  drawables: Drawable[]
  waiting: EngineThumbnail[]
} {
  const drawables: Drawable[] = []
  const waiting: EngineThumbnail[] = []
  for (const thumbnail of input.planned) {
    const id = idOf(thumbnail)
    if (thumbnail.from !== ThumbnailFrom.Engine) {
      waiting.push({ ...id, from: thumbnail.from })
      continue
    }
    const start = startOf(input.pictureUrl, thumbnail.plan, input.tiles)
    if (start !== undefined) {
      drawables.push({ id, plan: thumbnail.plan, start })
      continue
    }
    const last = input.shown?.find((shown) => sameId(shown, id))?.picture
    waiting.push(
      last === undefined
        ? { ...id, from: ThumbnailFrom.Engine }
        : { ...id, from: ThumbnailFrom.Engine, picture: last },
    )
  }
  return { drawables, waiting }
}

/**
 * Draws the small pictures of a document's steps, or of a workflow's diagram
 * nodes, with the browser engine (decisions 12, 36 and 37 of the browser
 * preview to-do), all in one render,
 * each inside 96 px, and gives each as an object URL. A picture shown
 * already is kept, not drawn again; one that starts on a server picture the
 * server has not made yet keeps the picture it shows. The pictures of steps
 * with no browser version, and of steps with nothing to show, are given with
 * no picture: the server's thumbnail job draws the former. Gives undefined,
 * having freed what it drew, when `signal` says the pictures are no longer
 * wanted.
 */
export async function drawThumbnails(
  input: ThumbnailDrawInput,
  client: RenderEngineClient,
  pictures: PictureLoader,
  toUrl: BitmapUrl,
  signal: AbortSignal,
): Promise<EngineThumbnail[] | undefined> {
  const { drawables, waiting } = sortPlanned(input)
  const reading = await readAll(drawables, pictures, signal)
  if (signal.aborted) return undefined
  const renders = drawables.map((drawable) => renderOf(drawable, reading))
  const kept = shownPictures(input.shown)
  const request = combinedRequest(
    renders.filter(
      (render): render is ThumbnailRender =>
        render !== undefined && !kept.has(render.key),
    ),
  )
  const drawn =
    request === undefined
      ? new Map<string, ImageBitmap>()
      : await client.render(
          request,
          supplyFrom(reading.addresses, pictures, signal),
        )
  if (signal.aborted) {
    closeAll(drawn.values())
    return undefined
  }
  const urls = await urlsOf(drawn, toUrl, signal)
  if (urls === undefined) return undefined
  const made = drawables.map((drawable, index) =>
    madeThumbnail(drawable.id, renders[index], kept, urls),
  )
  return inPlannedOrder(input.planned, [...made, ...waiting])
}

function madeThumbnail(
  id: ThumbnailId,
  render: ThumbnailRender | undefined,
  kept: ReadonlyMap<string, DrawnThumbnail>,
  urls: ReadonlyMap<string, string>,
): EngineThumbnail {
  const url =
    render === undefined
      ? undefined
      : (kept.get(render.key)?.url ?? urls.get(render.key))
  if (render === undefined || url === undefined) {
    return { ...id, from: ThumbnailFrom.Engine }
  }
  return {
    ...id,
    from: ThumbnailFrom.Engine,
    picture: { key: render.key, url, size: render.size },
  }
}

function inPlannedOrder(
  planned: ReadonlyArray<PlannedThumbnail>,
  thumbnails: ReadonlyArray<EngineThumbnail>,
): EngineThumbnail[] {
  const ordered: EngineThumbnail[] = []
  for (const thumbnail of planned) {
    const found = thumbnails.find((each) => sameId(each, thumbnail))
    if (found !== undefined) ordered.push(found)
  }
  return ordered
}
