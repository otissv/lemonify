import type { MaskPainting } from '@/features/masks/mask-coverage'
import type { Stroke } from '@/features/painting/stroke'
import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'
import { strokeBox, uniteBoxes } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
import type { LayDraw } from '@/features/render-engine/stroke-draws'
import { PAINT_VERSION } from '@/features/render-engine/versions/stroke-versions'
import {
  ALPHA,
  CHANNELS,
  LEVELS,
  lowerLevel,
  nearestLevel,
} from '@/features/render-engine/pictures/dab-cover'
import { strokeDabs } from '@/features/render-engine/pictures/dab-drawing'

/** A picture being painted: its box in the painting's pixels and its pixels, premultiplied, as floats in 0 to 1. */
export interface Canvas {
  box: Box
  width: number
  height: number
  pixels: Float32Array
}

/** Lays one pixel of a stroke's dabs (at `from` in `dabs`) on the picture's pixel at `at`, at the stroke's opacity, as `LayStroke` does, in float colour. */
export function layPixel(
  pixels: Float32Array,
  at: number,
  dabs: ArrayLike<number>,
  from: number,
  opacity: number,
): void {
  const alpha = nearestLevel(((dabs[from + ALPHA] ?? 0) / LEVELS) * opacity)
  if (alpha <= 0) return
  const under = 1 - alpha
  for (let channel = 0; channel < ALPHA; channel += 1) {
    const faded = nearestLevel(((dabs[from + channel] ?? 0) / LEVELS) * opacity)
    const straight =
      Math.min(Math.floor((faded / alpha) * LEVELS + 0.001), LEVELS) / LEVELS
    pixels[at + channel] =
      straight * alpha + (pixels[at + channel] ?? 0) * under
  }
  pixels[at + ALPHA] = alpha + (pixels[at + ALPHA] ?? 0) * under
}

/** Lays the stroke's dabs on the picture at its opacity, as `LayStroke` does, in float colour. */
function layDabs(draw: LayDraw, dabs: Uint8ClampedArray, canvas: Canvas): void {
  const opacity = nearestLevel(draw.opacity)
  const { pixels } = canvas
  for (let index = 0; index < pixels.length; index += CHANNELS)
    layPixel(pixels, index, dabs, index, opacity)
}

/** Rounds one pixel to 8-bit straight colour and opens it again, as `StrokeClose` and `StrokeOpen` do. */
export function roundPixel(pixels: Float32Array, at: number): void {
  const alpha = pixels[at + ALPHA] ?? 0
  if (alpha <= 0) {
    for (let channel = 0; channel < CHANNELS; channel += 1)
      pixels[at + channel] = 0
    return
  }
  const kept = lowerLevel(alpha)
  for (let channel = 0; channel < ALPHA; channel += 1)
    pixels[at + channel] =
      lowerLevel((pixels[at + channel] ?? 0) / alpha) * kept
  pixels[at + ALPHA] = kept
}

/** Rounds the picture to 8-bit straight colour and opens it again, at the end of each group. */
function rounded(canvas: Canvas): void {
  const { pixels } = canvas
  for (let index = 0; index < pixels.length; index += CHANNELS)
    roundPixel(pixels, index)
}

/** Whether a mask's painting can have the stroke: a plain brush stroke, with no selection. */
export function paintsMask(stroke: Stroke): boolean {
  return stroke.tool === 'paint' && stroke.selection === undefined
}

/**
 * The part a stroke's dabs are placed in, drawn over `box`: from the top
 * left corner of its clip, so its dabs are the same numbers in 32 bits
 * whatever box it is drawn in, at every move of a stroke being drawn and in
 * every drawing of a painting at one scale.
 */
export function dabArea(stroke: Stroke, scale: PaintScale, box: Box): Box {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  for (const [x, y] of stroke.clip) {
    left = Math.min(left, x)
    top = Math.min(top, y)
  }
  const originX = Math.floor(left * scale.x)
  const originY = Math.floor(top * scale.y)
  return {
    left: originX,
    top: originY,
    right: Math.max(box.right, originX + 1),
    bottom: Math.max(box.bottom, originY + 1),
  }
}

/** The stroke's draw over `box`, its dabs placed in its `dabArea`. */
export function drawOf(
  stroke: Stroke,
  scale: PaintScale,
  box: Box,
): LayDraw | undefined {
  if (!paintsMask(stroke))
    throw new RenderPlanError(
      'A mask is painted with plain brush strokes only.',
    )
  const area = dabArea(stroke, scale, box)
  const draw = PAINT_VERSION.draw(stroke, { scale, area, surface: area })
  if (draw === undefined) return undefined
  if (draw.kind !== StrokeDrawKind.Lay)
    throw new RenderPlanError('A brush stroke is laid down.')
  return draw
}

/** One pixel as 8-bit straight colour; left as it is, clear, when nothing covers it. */
export function bytePixel(
  pixels: Float32Array,
  at: number,
  bytes: Uint8Array,
  to: number,
): void {
  const alpha = pixels[at + ALPHA] ?? 0
  if (alpha <= 0) return
  for (let channel = 0; channel < ALPHA; channel += 1)
    bytes[to + channel] = Math.round(
      ((pixels[at + channel] ?? 0) / alpha) * LEVELS,
    )
  bytes[to + ALPHA] = Math.round(alpha * LEVELS)
}

function bytesOf(canvas: Canvas): Uint8Array<ArrayBuffer> {
  const { pixels } = canvas
  const bytes = new Uint8Array(pixels.length)
  for (let index = 0; index < pixels.length; index += CHANNELS)
    bytePixel(pixels, index, bytes, index)
  return bytes
}

/** Puts a painting drawn before, 8-bit straight colour, on the canvas in premultiplied float colour, as `StrokeOpen` opens it. */
function opened(start: MaskPainting, canvas: Canvas): void {
  for (let row = 0; row < start.height; row += 1)
    for (let column = 0; column < start.width; column += 1) {
      const from = (row * start.width + column) * CHANNELS
      const alpha = (start.data[from + ALPHA] ?? 0) / LEVELS
      if (alpha <= 0) continue
      const x = start.left - canvas.box.left + column
      const y = start.top - canvas.box.top + row
      const to = (y * canvas.width + x) * CHANNELS
      for (let channel = 0; channel < ALPHA; channel += 1)
        canvas.pixels[to + channel] =
          ((start.data[from + channel] ?? 0) / LEVELS) * alpha
      canvas.pixels[to + ALPHA] = alpha
    }
}

export const NOTHING_PAINTED: MaskPainting = {
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  data: new Uint8Array(),
}

/**
 * The strokes laid on `start` in float colour, rounded at the end of each
 * whole group of them as `StrokeClose` rounds, but not after the last when
 * it does not end a group: what a stroke laid after them is laid on, over
 * their box widened by `margin` so it holds the edges of their dabs that a
 * larger picture would show. Undefined when nothing is painted.
 */
export function laidStrokes(
  strokes: ReadonlyArray<Stroke>,
  scale: PaintScale,
  start: MaskPainting = NOTHING_PAINTED,
  margin = 0,
): Canvas | undefined {
  let surface: Box | undefined =
    start.width === 0 || start.height === 0
      ? undefined
      : {
          left: start.left,
          top: start.top,
          right: start.left + start.width,
          bottom: start.top + start.height,
        }
  for (const stroke of strokes) {
    const box = strokeBox(stroke, scale)
    if (box !== undefined) surface = uniteBoxes(surface, box)
  }
  if (surface === undefined) return undefined
  surface = {
    left: surface.left - margin,
    top: surface.top - margin,
    right: surface.right + margin,
    bottom: surface.bottom + margin,
  }
  const width = surface.right - surface.left
  const height = surface.bottom - surface.top
  const canvas: Canvas = {
    box: surface,
    width,
    height,
    pixels: new Float32Array(width * height * CHANNELS),
  }
  opened(start, canvas)
  for (const [index, stroke] of strokes.entries()) {
    const draw = drawOf(stroke, scale, surface)
    if (draw !== undefined)
      layDabs(
        draw,
        strokeDabs(
          stroke,
          draw,
          scale,
          dabArea(stroke, scale, surface),
          surface,
        ).pixels,
        canvas,
      )
    if ((index + 1) % CHECKPOINT_EVERY === 0) rounded(canvas)
  }
  return canvas
}

/**
 * A mask's painting drawn on the CPU at `scale` (masks decisions 6 and 23),
 * as the engines' `Dab`, `LayStroke` and `StrokeClose` draw a painted
 * layer and the server draws it with libvips: each stroke's dabs drawn
 * together in 8 bits, laid at the stroke's opacity in float colour, and the
 * painting rounded once at the end of each group of strokes. The shared
 * mask code reads it, so a painted mask is worked out in the browser as the
 * server works it out. A mask is painted with plain brush strokes only.
 * `start` is the painting drawn before these strokes, rounded at the end of
 * a group, which they are drawn on.
 */
export function paintingRaster(
  strokes: ReadonlyArray<Stroke>,
  scale: PaintScale,
  start: MaskPainting = NOTHING_PAINTED,
): MaskPainting {
  const canvas = laidStrokes(strokes, scale, start)
  if (canvas === undefined) return NOTHING_PAINTED
  if (strokes.length % CHECKPOINT_EVERY !== 0) rounded(canvas)
  return {
    left: canvas.box.left,
    top: canvas.box.top,
    width: canvas.width,
    height: canvas.height,
    data: bytesOf(canvas),
  }
}
