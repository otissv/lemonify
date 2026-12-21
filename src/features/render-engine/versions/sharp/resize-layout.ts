import type { PictureSize } from '@/features/pipeline/canvas'
import type { Point } from '@/features/pipeline/layer-geometry'
import type { FillColour } from '@/features/render-engine/pictures/fill-picture'
import type { Shrink } from '@/features/render-engine/pictures/resized-picture'
import { sharpBackground } from '@/features/render-engine/versions/sharp/sharp-colour'
import type { SharpOpOf } from '@/features/render-engine/versions/sharp/sharp-step-version'

type ResizeOp = SharpOpOf<'resize'>

/** Sharp's gravities and the positions that mean the same, as numbers (`resize.mjs`). */
const GRAVITIES: Readonly<Record<string, number>> = {
  center: 0,
  centre: 0,
  north: 1,
  east: 2,
  south: 3,
  west: 4,
  northeast: 5,
  southeast: 6,
  southwest: 7,
  northwest: 8,
  top: 1,
  right: 2,
  bottom: 3,
  left: 4,
  'right top': 5,
  'right bottom': 6,
  'left bottom': 7,
  'left top': 8,
}

const Gravity = {
  Centre: 0,
  North: 1,
  East: 2,
  South: 3,
  West: 4,
  Northeast: 5,
  Southeast: 6,
  Southwest: 7,
  Northwest: 8,
} as const

/** A position as Sharp numbers it; undefined for `entropy` and `attention`, which choose by what the picture holds. */
export function gravityOf(position: ResizeOp['position']): number | undefined {
  if (position === undefined) return Gravity.Centre
  if (typeof position === 'number')
    return position <= Gravity.Northwest ? position : undefined
  return GRAVITIES[position]
}

/** libvips' kernel when a resize names none. */
const DEFAULT_KERNEL = 'lanczos3'

const Canvas = {
  Crop: 'crop',
  Embed: 'embed',
  Max: 'max',
  Min: 'min',
  IgnoreAspect: 'ignore-aspect',
} as const

type Canvas = (typeof Canvas)[keyof typeof Canvas]

const CANVASES: Readonly<Record<NonNullable<ResizeOp['fit']>, Canvas>> = {
  cover: Canvas.Crop,
  contain: Canvas.Embed,
  inside: Canvas.Max,
  outside: Canvas.Min,
  fill: Canvas.IgnoreAspect,
}

/** Sharp's black, the background of a resize that names none. */
const OPAQUE_BLACK: FillColour = [0, 0, 0, 1]

/** How much each side shrinks, as Sharp's `ResolveShrink` works it out. */
function resolveShrink(
  size: PictureSize,
  op: ResizeOp,
  canvas: Canvas,
): Shrink {
  let across = 1
  let down = 1
  const { width, height } = op
  if (width !== undefined && height !== undefined) {
    across = size.width / width
    down = size.height / height
    if (canvas === Canvas.Crop || canvas === Canvas.Min)
      across = down = Math.min(across, down)
    if (canvas === Canvas.Embed || canvas === Canvas.Max)
      across = down = Math.max(across, down)
  } else if (width !== undefined) {
    across = size.width / width
    if (canvas !== Canvas.IgnoreAspect) down = across
  } else if (height !== undefined) {
    down = size.height / height
    if (canvas !== Canvas.IgnoreAspect) across = down
  }
  if (op.withoutReduction === true) {
    across = Math.min(1, across)
    down = Math.min(1, down)
  } else if (op.withoutEnlargement === true) {
    across = Math.max(1, across)
    down = Math.max(1, down)
  }
  return {
    across: Math.min(across, size.width),
    down: Math.min(down, size.height),
  }
}

/** C++'s integer division of a number that is never negative here. */
function half(value: number): number {
  return Math.trunc(value / 2)
}

/** Where Sharp's `CalculateEmbedPosition` puts a picture in a larger one. */
function embedAt(
  inner: PictureSize,
  outer: PictureSize,
  gravity: number,
): Point {
  const spare = {
    width: outer.width - inner.width,
    height: outer.height - inner.height,
  }
  const across = [
    half(spare.width),
    half(spare.width),
    spare.width,
    half(spare.width),
    0,
    spare.width,
    spare.width,
    0,
    0,
  ]
  const down = [
    half(spare.height),
    0,
    half(spare.height),
    spare.height,
    half(spare.height),
    0,
    spare.height,
    spare.height,
    0,
  ]
  return { left: across[gravity] ?? 0, top: down[gravity] ?? 0 }
}

/** Where Sharp's `CalculateCrop` cuts a smaller picture from a larger one, as a negative place. */
function cropAt(
  outer: PictureSize,
  inner: PictureSize,
  gravity: number,
): Point {
  const spare = {
    width: outer.width - inner.width,
    height: outer.height - inner.height,
  }
  const middle = {
    width: half(spare.width + 1),
    height: half(spare.height + 1),
  }
  const across = [
    middle.width,
    middle.width,
    spare.width,
    middle.width,
    0,
    spare.width,
    spare.width,
    0,
    0,
  ]
  const down = [
    middle.height,
    0,
    middle.height,
    spare.height,
    middle.height,
    0,
    spare.height,
    spare.height,
    0,
  ]
  return { left: 0 - (across[gravity] ?? 0), top: 0 - (down[gravity] ?? 0) }
}

function backgroundOf(op: ResizeOp): FillColour | undefined {
  return op.background === undefined
    ? OPAQUE_BLACK
    : sharpBackground(op.background)
}

/** Whether the browser resizes with these options as Sharp does, whatever the picture: lanczos3, a gravity or a position, and a background it reads as Sharp does (decision 31). */
export function resizeMatches(op: ResizeOp): boolean {
  const kernel = op.kernel ?? DEFAULT_KERNEL
  return (
    kernel === DEFAULT_KERNEL &&
    gravityOf(op.position) !== undefined &&
    backgroundOf(op) !== undefined
  )
}

/** A resize as Sharp lays it out, at full size. */
export interface ResizeLayout {
  /** The size the picture is resampled to; undefined when Sharp does not resample it. */
  resized: PictureSize | undefined
  /** How much libvips is told each side shrinks, which `resized` is rounded from. */
  shrink: Shrink
  /** The size of the result. */
  output: PictureSize
  /** Where the resampled picture lands in the result: inside it for an embed, up and to the left for a crop. */
  at: Point
  /** What an embed shows around the picture. */
  background: FillColour
}

/**
 * A resize laid out as Sharp's pipeline lays it out: the shrink each side
 * takes (`ResolveShrink`), the size libvips resamples to, then a crop
 * (`cover`) or an embed (`contain`) to the size asked for. Undefined for
 * options the browser cannot match (decision 31 of the browser preview
 * to-do): a kernel other than lanczos3, a position chosen by what the
 * picture holds, or a background written as Sharp reads it and the browser
 * does not.
 */
export function resizeLayout(
  size: PictureSize,
  op: ResizeOp,
): ResizeLayout | undefined {
  const gravity = gravityOf(op.position)
  const background = backgroundOf(op)
  if (gravity === undefined || background === undefined || !resizeMatches(op))
    return undefined
  const canvas = CANVASES[op.fit ?? 'cover']
  const shrink = resolveShrink(size, op, canvas)
  const resampled = shrink.across !== 1 || shrink.down !== 1
  const scaled = resampled
    ? {
        width: Math.round(size.width / shrink.across),
        height: Math.round(size.height / shrink.down),
      }
    : size
  const asked = {
    width: op.width ?? scaled.width,
    height: op.height ?? scaled.height,
  }
  const resized = resampled ? scaled : undefined
  const same = asked.width === scaled.width && asked.height === scaled.height
  if (
    same ||
    canvas === Canvas.Max ||
    canvas === Canvas.Min ||
    canvas === Canvas.IgnoreAspect
  ) {
    return {
      resized,
      shrink,
      output: scaled,
      at: { left: 0, top: 0 },
      background,
    }
  }
  if (canvas === Canvas.Embed) {
    const output = {
      width: Math.max(scaled.width, asked.width),
      height: Math.max(scaled.height, asked.height),
    }
    return {
      resized,
      shrink,
      output,
      at: embedAt(scaled, asked, gravity),
      background,
    }
  }
  const output = {
    width: Math.min(scaled.width, asked.width),
    height: Math.min(scaled.height, asked.height),
  }
  return {
    resized,
    shrink,
    output,
    at: cropAt(scaled, output, gravity),
    background,
  }
}
