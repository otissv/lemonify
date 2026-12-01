import { createHash } from 'node:crypto'

import sharp from 'sharp'
import type { Blend, OverlayOptions } from 'sharp'

import type { Stroke, StrokePoint } from '@/features/painting/stroke'

import { CHANNELS } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'

/** Strokes are drawn in groups of this many; the painting after each group is kept as a checkpoint (decision 16 of the painting to-do). */
export const CHECKPOINT_EVERY = 16
/** The most dabs one stroke is drawn with; a longer stroke spaces them further apart, so a stroke cannot make the server draw without end. */
export const MAX_DABS_PER_STROKE = 20_000
/** The narrowest the brush gets at the lightest pressure, as a share of its size. */
const MIN_PRESSURE = 0.05
/** The smallest gap between dabs, in layer pixels. */
const MIN_SPACING = 0.25
const DECIMALS = 100

/** A stroke with the digest of everything painted up to it, which names a checkpoint by content. */
export interface PaintStroke {
  stroke: Stroke
  digest: string
}

/** A painting drawn on its own: RGBA pixels and where their top left corner is in the layer's coordinates, at the scale the painting was drawn at. */
export interface PaintRaster {
  image: RawImage
  left: number
  top: number
}

/** Where checkpoints are kept: only a cache, so a missing or unreadable one is drawn again. */
export interface PaintCheckpoints {
  read(key: string): Promise<PaintRaster | undefined>
  write(key: string, raster: PaintRaster): Promise<void>
}

export interface PaintScale {
  x: number
  y: number
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

function round(value: number): number {
  return Math.round(value * DECIMALS) / DECIMALS
}

function unite(a: Box | undefined, b: Box): Box {
  if (a === undefined) return b
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}

/** The pixels a stroke can touch at `scale`: its path widened by the brush, kept inside its clip, on whole pixels. Undefined when that is nothing. */
function strokeBox(stroke: Stroke, scale: PaintScale): Box | undefined {
  const radius = stroke.brush.size / 2
  let path: Box | undefined
  for (const [x, y] of stroke.points) {
    path = unite(path, {
      left: x - radius,
      top: y - radius,
      right: x + radius,
      bottom: y + radius,
    })
  }
  let clip: Box | undefined
  for (const [x, y] of stroke.clip) {
    clip = unite(clip, { left: x, top: y, right: x, bottom: y })
  }
  if (path === undefined || clip === undefined) return undefined
  const left = Math.floor(Math.max(path.left, clip.left) * scale.x)
  const top = Math.floor(Math.max(path.top, clip.top) * scale.y)
  const right = Math.ceil(Math.min(path.right, clip.right) * scale.x)
  const bottom = Math.ceil(Math.min(path.bottom, clip.bottom) * scale.y)
  if (right <= left || bottom <= top) return undefined
  return { left, top, right, bottom }
}

/** The brush's dabs along the path: x, y and radius, spaced by the brush's spacing, the radius following the pressure. */
function dabs(stroke: Stroke): Array<[number, number, number]> {
  const { size, spacing } = stroke.brush
  const radius = size / 2
  const points = stroke.points
  let length = 0
  for (let index = 1; index < points.length; index += 1) {
    const [ax, ay] = points[index - 1] ?? [0, 0]
    const [bx, by] = points[index] ?? [0, 0]
    length += Math.hypot(bx - ax, by - ay)
  }
  const step = Math.max(
    MIN_SPACING,
    (size * spacing) / 100,
    length / MAX_DABS_PER_STROKE,
  )
  const first = points[0]
  if (first === undefined) return []
  const placed: Array<[number, number, number]> = [dab(first, radius)]
  let carried = 0
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]
    const to = points[index]
    if (from === undefined || to === undefined) continue
    const span = Math.hypot(to[0] - from[0], to[1] - from[1])
    let at = step - carried
    while (at <= span) {
      const t = span === 0 ? 0 : at / span
      placed.push(
        dab(
          [
            from[0] + (to[0] - from[0]) * t,
            from[1] + (to[1] - from[1]) * t,
            from[2] + (to[2] - from[2]) * t,
          ],
          radius,
        ),
      )
      at += step
    }
    carried = span - (at - step)
  }
  return placed
}

function dab(point: StrokePoint, radius: number): [number, number, number] {
  return [point[0], point[1], radius * Math.max(MIN_PRESSURE, point[2])]
}

/** One stroke as an SVG the size of its box: its dabs, faded by flow, the whole stroke capped at its opacity and cut to its clip. */
function strokeSvg(stroke: Stroke, box: Box, scale: PaintScale): string {
  const { hardness, opacity, flow } = stroke.brush
  const colour = stroke.tool === 'paint' ? stroke.colour : '#000000'
  const fill = hardness >= 100 ? colour : 'url(#brush)'
  const gradient =
    hardness >= 100
      ? ''
      : `<radialGradient id="brush"><stop offset="${hardness}%" stop-color="${colour}" stop-opacity="1"/><stop offset="100%" stop-color="${colour}" stop-opacity="0"/></radialGradient>`
  const clip = stroke.clip.map(([x, y]) => `${round(x)},${round(y)}`).join(' ')
  const circles = dabs(stroke)
    .map(
      ([x, y, r]) =>
        `<circle cx="${round(x)}" cy="${round(y)}" r="${round(r)}"/>`,
    )
    .join('')
  const width = box.right - box.left
  const height = box.bottom - box.top
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs>${gradient}<clipPath id="clip"><polygon points="${clip}"/></clipPath></defs>`,
    `<g opacity="${opacity / 100}">`,
    `<g transform="translate(${-box.left} ${-box.top}) scale(${scale.x} ${scale.y})" clip-path="url(#clip)">`,
    `<g fill="${fill}" fill-opacity="${flow / 100}">${circles}</g>`,
    '</g></g></svg>',
  ].join('')
}

function blank(width: number, height: number): RawImage {
  return { data: Buffer.alloc(width * height * CHANNELS), width, height }
}

/** The raster grown to cover `box` too, its pixels where they were. */
async function grown(
  raster: PaintRaster | undefined,
  box: Box,
): Promise<PaintRaster> {
  const covered =
    raster === undefined
      ? box
      : unite(box, {
          left: raster.left,
          top: raster.top,
          right: raster.left + raster.image.width,
          bottom: raster.top + raster.image.height,
        })
  const width = covered.right - covered.left
  const height = covered.bottom - covered.top
  if (
    raster !== undefined &&
    raster.left === covered.left &&
    raster.top === covered.top &&
    raster.image.width === width &&
    raster.image.height === height
  ) {
    return raster
  }
  const image = blank(width, height)
  if (raster !== undefined) {
    const rowBytes = raster.image.width * CHANNELS
    for (let row = 0; row < raster.image.height; row += 1) {
      const from = row * rowBytes
      const to =
        ((row + raster.top - covered.top) * width +
          (raster.left - covered.left)) *
        CHANNELS
      raster.image.data.copy(image.data, to, from, from + rowBytes)
    }
  }
  return { image, left: covered.left, top: covered.top }
}

/** Draws a group of strokes onto the raster in one pass, each as its own layer: paint over what is there, the eraser taking it away. */
async function drawGroup(
  raster: PaintRaster | undefined,
  group: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
): Promise<PaintRaster | undefined> {
  let next = raster
  const placed: Array<{ stroke: Stroke; box: Box }> = []
  for (const { stroke } of group) {
    const box = strokeBox(stroke, scale)
    if (box === undefined) continue
    if (stroke.tool === 'paint') next = await grown(next, box)
    placed.push({ stroke, box })
  }
  if (next === undefined) return undefined
  const target = next
  const overlays: OverlayOptions[] = []
  for (const { stroke, box } of placed) {
    const left = Math.max(box.left, target.left)
    const top = Math.max(box.top, target.top)
    const right = Math.min(box.right, target.left + target.image.width)
    const bottom = Math.min(box.bottom, target.top + target.image.height)
    if (right <= left || bottom <= top) continue
    const clipped = { left, top, right, bottom }
    const blend: Blend = stroke.tool === 'eraser' ? 'dest-out' : 'over'
    overlays.push({
      input: Buffer.from(strokeSvg(stroke, clipped, scale)),
      left: left - target.left,
      top: top - target.top,
      blend,
    })
  }
  if (overlays.length === 0) return target
  const { width, height } = target.image
  const { data, info } = await sharp(target.image.data, {
    raw: { width, height, channels: CHANNELS },
  })
    .composite(overlays)
    .raw()
    .toBuffer({ resolveWithObject: true })
  return {
    image: { data, width: info.width, height: info.height },
    left: target.left,
    top: target.top,
  }
}

/** What a painting is drawn on, before its first stroke: the layer's image, sized and placed, by content and place. Empty when it starts blank. */
function baseIdentity(base: PaintRaster | undefined): string {
  if (base === undefined) return ''
  const { image, left, top } = base
  return createHash('sha256')
    .update(`${image.width}x${image.height}+${left}+${top}:`)
    .update(image.data)
    .digest('hex')
}

/** The name of the checkpoint after `stroke` at `scale` on the base named `base`: everything painted up to it, by content, the scale, and what it was painted on. */
export function checkpointKey(
  stroke: PaintStroke,
  scale: PaintScale,
  base: string,
): string {
  return createHash('sha256')
    .update(`${stroke.digest}@${scale.x}x${scale.y}/${base}`)
    .digest('hex')
}

/** The newest checkpoint kept for the painting, and how many strokes it covers; none when no checkpoint is kept. */
async function latestCheckpoint(
  strokes: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
  checkpoints: PaintCheckpoints,
  base: string,
): Promise<{ raster: PaintRaster | undefined; done: number }> {
  for (
    let done = Math.floor(strokes.length / CHECKPOINT_EVERY) * CHECKPOINT_EVERY;
    done > 0;
    done -= CHECKPOINT_EVERY
  ) {
    const last = strokes[done - 1]
    if (last === undefined) continue
    const raster = await checkpoints.read(checkpointKey(last, scale, base))
    if (raster !== undefined) return { raster, done }
  }
  return { raster: undefined, done: 0 }
}

/** How a painting is drawn: where its checkpoints are kept, and what it is painted on. */
export interface PaintOptions {
  checkpoints?: PaintCheckpoints
  /** The layer's image, sized and placed, which the strokes act on as on paint: the eraser takes its pixels away too. Never changed. */
  base?: PaintRaster
}

/**
 * Draws a painting at `scale` (the layer's own size to the size it is drawn
 * at), its strokes in the order they were made, in groups of
 * `CHECKPOINT_EVERY`, on the base when there is one. It starts from the
 * newest checkpoint kept, and keeps one after every whole group, so a new
 * stroke is drawn on the latest checkpoint rather than replayed from the
 * start; since groups always start at the same strokes, and a checkpoint is
 * named by the base too, a checkpoint gives exactly the picture replaying
 * would. Undefined when nothing is painted and there is no base.
 */
export async function renderPainting(
  strokes: ReadonlyArray<PaintStroke>,
  scale: PaintScale,
  { checkpoints, base }: PaintOptions = {},
): Promise<PaintRaster | undefined> {
  const baseName = checkpoints === undefined ? '' : baseIdentity(base)
  const latest =
    checkpoints === undefined
      ? { raster: undefined, done: 0 }
      : await latestCheckpoint(strokes, scale, checkpoints, baseName)
  let raster = latest.raster ?? base
  let done = latest.done
  while (done < strokes.length) {
    const end = Math.min(done + CHECKPOINT_EVERY, strokes.length)
    raster = await drawGroup(raster, strokes.slice(done, end), scale)
    const last = strokes[end - 1]
    if (
      end % CHECKPOINT_EVERY === 0 &&
      raster !== undefined &&
      last !== undefined
    ) {
      await checkpoints?.write(checkpointKey(last, scale, baseName), raster)
    }
    done = end
  }
  return raster
}
