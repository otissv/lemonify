import type { MaskPainting } from '@/features/masks/mask-coverage'
import type { Stroke } from '@/features/painting/stroke'
import { CHECKPOINT_EVERY } from '@/features/painting/stroke-groups'
import { strokeBox, uniteBoxes } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  DAB_NUMBERS,
  StrokeDrawKind,
} from '@/features/render-engine/stroke-draws'
import type { LayDraw } from '@/features/render-engine/stroke-draws'
import { PAINT_VERSION } from '@/features/render-engine/versions/stroke-versions'

const CHANNELS = 4
const ALPHA = 3
const LEVELS = 255
/** Rows cairo's rasteriser samples in each pixel, as `Dab` takes them. */
const ROWS = 15
/** Samples each way in a pixel the clip's edge crosses, as `Dab` takes them. */
const GRID = 16
/** Cairo's tolerance for flattening a curve, squared, in pixels. */
const TOLERANCE_SQUARED = 0.01
/** The control points of a quarter of librsvg's circle, as a share of the radius. */
const ARC = 0.5522847498
const MOST_HALVINGS = 4
const MOST_EDGES = 64
/** Past this radius a dab is measured as its ellipse, not flattened. */
const FLAT_RADIUS = 4
/** How far past its radii a dab's quad reaches, as `Dab`'s vertex shader draws it. */
const QUAD_MARGIN = 2

type Point = readonly [number, number]

function nearestLevel(value: number): number {
  return (
    Math.min(LEVELS, Math.max(0, Math.floor(value * LEVELS + 0.5))) / LEVELS
  )
}

function lowerLevel(value: number): number {
  return Math.min(1, Math.max(0, Math.floor(value * LEVELS + 0.001) / LEVELS))
}

function turned(quarter: number, x: number, y: number): Point {
  if (quarter === 1) return [-y, x]
  if (quarter === 2) return [-x, -y]
  if (quarter === 3) return [y, -x]
  return [x, y]
}

function mix(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** The blossom of a quarter of the circle's cubic, as `Dab` works it out. */
function blossom(
  quarter: number,
  u: number,
  v: number,
  w: number,
  radii: Point,
): Point {
  const at = (x: number, y: number): Point => {
    const [tx, ty] = turned(quarter, x, y)
    return [tx * radii[0], ty * radii[1]]
  }
  const p0 = at(1, 0)
  const p1 = at(1, ARC)
  const p2 = at(ARC, 1)
  const p3 = at(0, 1)
  const a = mix(p0, p1, u)
  const b = mix(p1, p2, u)
  const c = mix(p2, p3, u)
  return mix(mix(a, b, v), mix(b, c, v), w)
}

function dot(a: Point, b: Point): number {
  return a[0] * b[0] + a[1] * b[1]
}

function minus(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1]]
}

function strayingSquared(
  quarter: number,
  start: number,
  end: number,
  radii: Point,
): number {
  const a = blossom(quarter, start, start, start, radii)
  let b = minus(blossom(quarter, start, start, end, radii), a)
  let c = minus(blossom(quarter, start, end, end, radii), a)
  const d = minus(blossom(quarter, end, end, end, radii), a)
  const v = dot(d, d)
  if (v > 0) {
    const ub = dot(b, d)
    if (ub >= v) b = minus(b, d)
    else if (ub > 0) b = minus(b, [(ub / v) * d[0], (ub / v) * d[1]])
    const uc = dot(c, d)
    if (uc >= v) c = minus(c, d)
    else if (uc > 0) c = minus(c, [(uc / v) * d[0], (uc / v) * d[1]])
  }
  return Math.max(dot(b, b), dot(c, c))
}

/** The corners of a small dab's circle as cairo flattens it, or none when it needs more than `Dab` draws. */
function flatCorners(radii: Point): Point[] {
  const corners: Point[] = []
  for (let quarter = 0; quarter < 4; quarter += 1) {
    let start = 0
    while (start < 1) {
      let end = 1
      let halvings = 0
      while (strayingSquared(quarter, start, end, radii) >= TOLERANCE_SQUARED) {
        if (halvings === MOST_HALVINGS) return []
        end = start + (end - start) * 0.5
        halvings += 1
      }
      if (corners.length === MOST_EDGES) return []
      corners.push(blossom(quarter, start, start, start, radii))
      start = end
    }
  }
  return corners
}

function rowCover(
  corners: ReadonlyArray<Point>,
  y: number,
  left: number,
): number {
  let lowest = Number.POSITIVE_INFINITY
  let highest = Number.NEGATIVE_INFINITY
  for (let index = 0; index < corners.length; index += 1) {
    const a = corners[index] ?? [0, 0]
    const b = corners[(index + 1) % corners.length] ?? [0, 0]
    if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
      const x = a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])
      lowest = Math.min(lowest, x)
      highest = Math.max(highest, x)
    }
  }
  if (highest < lowest) return 0
  return Math.min(
    1,
    Math.max(0, Math.min(highest, left + 1) - Math.max(lowest, left)),
  )
}

/** A dab placed for drawing: its middle and radii, and its circle flattened when it is small. */
interface PlacedDab {
  x: number
  y: number
  rx: number
  ry: number
  corners: ReadonlyArray<Point>
}

/** How much of the pixel whose middle is `hx`, `hy` the dab covers, as `Dab`'s `ellipseCover`. */
function ellipseCover(hx: number, hy: number, dab: PlacedDab): number {
  const spread = Math.hypot((hx - dab.x) / dab.rx, (hy - dab.y) / dab.ry)
  const shortest = Math.min(dab.rx, dab.ry)
  if ((spread - 1) * shortest > 1) return 0
  if ((1 - spread) * shortest > 1) return 1
  const left = hx - 0.5 - dab.x
  let covered = 0
  for (let row = 0; row < ROWS; row += 1) {
    const y = hy - 0.5 + (row + 0.5) / ROWS - dab.y
    if (dab.corners.length > 0) {
      covered += rowCover(dab.corners, y, left)
      continue
    }
    const across = y / dab.ry
    if (Math.abs(across) >= 1) continue
    const reach = dab.rx * Math.sqrt(1 - across * across)
    covered += Math.min(
      1,
      Math.max(0, Math.min(reach, left + 1) - Math.max(-reach, left)),
    )
  }
  return covered / ROWS
}

function clipCorners(clip: ReadonlyArray<number>): Point[] {
  const corners: Point[] = []
  for (let index = 0; index < 4; index += 1)
    corners.push([clip[index * 2] ?? 0, clip[index * 2 + 1] ?? 0])
  return corners
}

function insideClip(
  x: number,
  y: number,
  corners: ReadonlyArray<Point>,
): boolean {
  let winding = 0
  for (let index = 0; index < 4; index += 1) {
    const a = corners[index] ?? [0, 0]
    const b = corners[(index + 1) % 4] ?? [0, 0]
    const side = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])
    if (a[1] <= y) {
      if (b[1] > y && side > 0) winding += 1
    } else if (b[1] <= y && side < 0) winding -= 1
  }
  return winding !== 0
}

function edgeDistance(x: number, y: number, a: Point, b: Point): number {
  const ex = b[0] - a[0]
  const ey = b[1] - a[1]
  const lengthSquared = ex * ex + ey * ey
  if (lengthSquared <= 0) return Math.hypot(x - a[0], y - a[1])
  const along = Math.min(
    1,
    Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey) / lengthSquared),
  )
  return Math.hypot(x - (a[0] + ex * along), y - (a[1] + ey * along))
}

/** How much of the pixel the stroke's clip covers, as `Dab`'s `clipCover`. */
function clipCover(
  hx: number,
  hy: number,
  corners: ReadonlyArray<Point>,
): number {
  let nearest = Number.POSITIVE_INFINITY
  for (let index = 0; index < 4; index += 1)
    nearest = Math.min(
      nearest,
      edgeDistance(
        hx,
        hy,
        corners[index] ?? [0, 0],
        corners[(index + 1) % 4] ?? [0, 0],
      ),
    )
  if (nearest > 1) return insideClip(hx, hy, corners) ? 1 : 0
  let inside = 0
  for (let row = 0; row < GRID; row += 1)
    for (let column = 0; column < GRID; column += 1)
      if (
        insideClip(
          hx - 0.5 + (column + 0.5) / GRID,
          hy - 0.5 + (row + 0.5) / GRID,
          corners,
        )
      )
        inside += 1
  return inside / (GRID * GRID)
}

function brushFalloff(spread: number, hardness: number): number {
  if (hardness >= 1 || spread <= hardness) return 1
  if (spread >= 1) return 0
  return 1 - (spread - hardness) / (1 - hardness)
}

/** A picture being painted: its box in the painting's pixels and its pixels, premultiplied, as floats in 0 to 1. */
interface Canvas {
  box: Box
  width: number
  height: number
  pixels: Float32Array
}

/** Draws one stroke's dabs into `dabs`, 8-bit premultiplied, each blended over the last, as `Dab` draws them into an 8-bit texture. */
function drawDabs(
  draw: LayDraw,
  dabs: Uint8ClampedArray,
  canvas: Canvas,
): void {
  const corners = clipCorners(draw.clip)
  const numbers =
    draw.rest === undefined ? draw.dabs : [...draw.dabs, ...draw.rest]
  const [red, green, blue] = draw.colour
  for (let at = 0; at < numbers.length; at += DAB_NUMBERS) {
    const rx = numbers[at + 2] ?? 0
    const ry = numbers[at + 3] ?? 0
    const dab: PlacedDab = {
      x: numbers[at] ?? 0,
      y: numbers[at + 1] ?? 0,
      rx,
      ry,
      corners: Math.max(rx, ry) < FLAT_RADIUS ? flatCorners([rx, ry]) : [],
    }
    const left = Math.max(0, Math.floor(dab.x - rx - QUAD_MARGIN))
    const top = Math.max(0, Math.floor(dab.y - ry - QUAD_MARGIN))
    const right = Math.min(canvas.width, Math.ceil(dab.x + rx + QUAD_MARGIN))
    const bottom = Math.min(canvas.height, Math.ceil(dab.y + ry + QUAD_MARGIN))
    for (let y = top; y < bottom; y += 1) {
      for (let x = left; x < right; x += 1) {
        const hx = x + 0.5
        const hy = y + 0.5
        const cover = ellipseCover(hx, hy, dab) * clipCover(hx, hy, corners)
        if (cover <= 0) continue
        const falloff = brushFalloff(
          Math.hypot((hx - dab.x) / rx, (hy - dab.y) / ry),
          draw.hardness,
        )
        const source = nearestLevel(draw.flow * falloff)
        const alpha = nearestLevel(source * nearestLevel(cover))
        const index = (y * canvas.width + x) * CHANNELS
        const under = 1 - alpha
        dabs[index] = Math.round(
          (nearestLevel(red * alpha) + ((dabs[index] ?? 0) / LEVELS) * under) *
            LEVELS,
        )
        dabs[index + 1] = Math.round(
          (nearestLevel(green * alpha) +
            ((dabs[index + 1] ?? 0) / LEVELS) * under) *
            LEVELS,
        )
        dabs[index + 2] = Math.round(
          (nearestLevel(blue * alpha) +
            ((dabs[index + 2] ?? 0) / LEVELS) * under) *
            LEVELS,
        )
        dabs[index + ALPHA] = Math.round(
          (alpha + ((dabs[index + ALPHA] ?? 0) / LEVELS) * under) * LEVELS,
        )
      }
    }
  }
}

/** Lays the stroke's dabs on the picture at its opacity, as `LayStroke` does, in float colour. */
function layDabs(draw: LayDraw, dabs: Uint8ClampedArray, canvas: Canvas): void {
  const opacity = nearestLevel(draw.opacity)
  const { pixels } = canvas
  for (let index = 0; index < pixels.length; index += CHANNELS) {
    const alpha = nearestLevel(((dabs[index + ALPHA] ?? 0) / LEVELS) * opacity)
    if (alpha <= 0) continue
    const under = 1 - alpha
    for (let channel = 0; channel < ALPHA; channel += 1) {
      const faded = nearestLevel(
        ((dabs[index + channel] ?? 0) / LEVELS) * opacity,
      )
      const straight =
        Math.min(Math.floor((faded / alpha) * LEVELS + 0.001), LEVELS) / LEVELS
      pixels[index + channel] =
        straight * alpha + (pixels[index + channel] ?? 0) * under
    }
    pixels[index + ALPHA] = alpha + (pixels[index + ALPHA] ?? 0) * under
  }
}

/** Rounds the picture to 8-bit straight colour and opens it again, as `StrokeClose` and `StrokeOpen` do at the end of each group. */
function rounded(canvas: Canvas): void {
  const { pixels } = canvas
  for (let index = 0; index < pixels.length; index += CHANNELS) {
    const alpha = pixels[index + ALPHA] ?? 0
    if (alpha <= 0) {
      pixels.fill(0, index, index + CHANNELS)
      continue
    }
    const kept = lowerLevel(alpha)
    for (let channel = 0; channel < ALPHA; channel += 1)
      pixels[index + channel] =
        lowerLevel((pixels[index + channel] ?? 0) / alpha) * kept
    pixels[index + ALPHA] = kept
  }
}

/** Whether a mask's painting can have the stroke: a plain brush stroke, with no selection. */
export function paintsMask(stroke: Stroke): boolean {
  return stroke.tool === 'paint' && stroke.selection === undefined
}

function drawOf(
  stroke: Stroke,
  scale: PaintScale,
  box: Box,
): LayDraw | undefined {
  if (!paintsMask(stroke))
    throw new RenderPlanError(
      'A mask is painted with plain brush strokes only.',
    )
  const draw = PAINT_VERSION.draw(stroke, { scale, area: box, surface: box })
  if (draw === undefined) return undefined
  if (draw.kind !== StrokeDrawKind.Lay)
    throw new RenderPlanError('A brush stroke is laid down.')
  return draw
}

function bytesOf(canvas: Canvas): Uint8Array<ArrayBuffer> {
  const { pixels } = canvas
  const bytes = new Uint8Array(pixels.length)
  for (let index = 0; index < pixels.length; index += CHANNELS) {
    const alpha = pixels[index + ALPHA] ?? 0
    if (alpha <= 0) continue
    for (let channel = 0; channel < ALPHA; channel += 1)
      bytes[index + channel] = Math.round(
        ((pixels[index + channel] ?? 0) / alpha) * LEVELS,
      )
    bytes[index + ALPHA] = Math.round(alpha * LEVELS)
  }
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
  if (surface === undefined) return NOTHING_PAINTED
  const width = surface.right - surface.left
  const height = surface.bottom - surface.top
  const canvas: Canvas = {
    box: surface,
    width,
    height,
    pixels: new Float32Array(width * height * CHANNELS),
  }
  opened(start, canvas)
  const dabs = new Uint8ClampedArray(width * height * CHANNELS)
  for (const [index, stroke] of strokes.entries()) {
    const draw = drawOf(stroke, scale, surface)
    if (draw !== undefined) {
      dabs.fill(0)
      drawDabs(draw, dabs, canvas)
      layDabs(draw, dabs, canvas)
    }
    if ((index + 1) % CHECKPOINT_EVERY === 0 || index === strokes.length - 1)
      rounded(canvas)
  }
  return {
    left: surface.left,
    top: surface.top,
    width,
    height,
    data: bytesOf(canvas),
  }
}
