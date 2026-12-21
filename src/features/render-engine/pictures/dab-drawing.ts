import type { Stroke } from '@/features/painting/stroke'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { growthOf } from '@/features/painting/stroke-growth'
import {
  ALPHA,
  CHANNELS,
  FLAT_RADIUS,
  LEVELS,
  QUAD_MARGIN,
  brushFalloff,
  clipCorners,
  clipCover,
  edgeDistance,
  ellipseCover,
  flatCorners,
  insideClip,
  nearestLevel,
} from '@/features/render-engine/pictures/dab-cover'
import type {
  PlacedDab,
  Point,
} from '@/features/render-engine/pictures/dab-cover'
import { DAB_NUMBERS } from '@/features/render-engine/stroke-draws'
import type { LayDraw } from '@/features/render-engine/stroke-draws'

/** 8-bit premultiplied dabs over a box of the painting, one blended over the last, as `Dab` draws them into an 8-bit texture. */
export interface DabPixels {
  box: Box
  width: number
  height: number
  pixels: Uint8ClampedArray
}

/** How far past the dabs drawn so far a stroke's kept dabs reach when they must grow, so a stroke being drawn grows them now and then, not at every move. */
const GROW_SLACK = 128
/** How many scales a stroke being drawn keeps its dabs at: the canvas's level and the mask view's. */
const SCALES_KEPT = 4

function emptyDabs(box: Box): DabPixels {
  const width = box.right - box.left
  const height = box.bottom - box.top
  return {
    box,
    width,
    height,
    pixels: new Uint8ClampedArray(width * height * CHANNELS),
  }
}

/** Whether every pixel middle in the rectangle lies inside the clip, more than a pixel from its edge, so the clip covers each of them whole. The clip is a convex quad. */
function wellInside(
  corners: ReadonlyArray<Point>,
  left: number,
  top: number,
  right: number,
  bottom: number,
): boolean {
  const middles: Point[] = [
    [left + 0.5, top + 0.5],
    [right - 0.5, top + 0.5],
    [right - 0.5, bottom - 0.5],
    [left + 0.5, bottom - 0.5],
  ]
  for (const [x, y] of middles) {
    if (!insideClip(x, y, corners)) return false
    for (let index = 0; index < 4; index += 1) {
      const a = corners[index] ?? [0, 0]
      const b = corners[(index + 1) % 4] ?? [0, 0]
      if (edgeDistance(x, y, a, b) <= 1) return false
    }
  }
  return true
}

function isConvex(corners: ReadonlyArray<Point>): boolean {
  let sign = 0
  for (let index = 0; index < 4; index += 1) {
    const a = corners[index] ?? [0, 0]
    const b = corners[(index + 1) % 4] ?? [0, 0]
    const c = corners[(index + 2) % 4] ?? [0, 0]
    const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (turn === 0) continue
    if (sign === 0) sign = Math.sign(turn)
    else if (Math.sign(turn) !== sign) return false
  }
  return true
}

function blendOver(
  pixels: Uint8ClampedArray,
  index: number,
  colour: readonly [number, number, number],
  alpha: number,
): void {
  const under = 1 - alpha
  for (let channel = 0; channel < ALPHA; channel += 1)
    pixels[index + channel] = Math.round(
      (nearestLevel((colour[channel] ?? 0) * alpha) +
        ((pixels[index + channel] ?? 0) / LEVELS) * under) *
        LEVELS,
    )
  pixels[index + ALPHA] = Math.round(
    (alpha + ((pixels[index + ALPHA] ?? 0) / LEVELS) * under) * LEVELS,
  )
}

/**
 * Draws the dabs `from` up to `to` of a stroke's (`numbers` in the
 * pixels of `area`) into `target`, each blended over the last. A dab that
 * lies well inside the clip skips measuring it, which covers it whole.
 */
function drawDabRange(
  draw: LayDraw,
  numbers: ArrayLike<number>,
  from: number,
  to: number,
  area: Box,
  target: DabPixels,
): void {
  const shiftX = area.left - target.box.left
  const shiftY = area.top - target.box.top
  const corners: Point[] = []
  for (const [x, y] of clipCorners(draw.clip))
    corners.push([x + shiftX, y + shiftY])
  const convex = isConvex(corners)
  for (let dab = from; dab < to; dab += 1) {
    const at = dab * DAB_NUMBERS
    const rx = numbers[at + 2] ?? 0
    const ry = numbers[at + 3] ?? 0
    const placed: PlacedDab = {
      x: (numbers[at] ?? 0) + shiftX,
      y: (numbers[at + 1] ?? 0) + shiftY,
      rx,
      ry,
      corners: Math.max(rx, ry) < FLAT_RADIUS ? flatCorners([rx, ry]) : [],
    }
    const left = Math.max(0, Math.floor(placed.x - rx - QUAD_MARGIN))
    const top = Math.max(0, Math.floor(placed.y - ry - QUAD_MARGIN))
    const right = Math.min(target.width, Math.ceil(placed.x + rx + QUAD_MARGIN))
    const bottom = Math.min(
      target.height,
      Math.ceil(placed.y + ry + QUAD_MARGIN),
    )
    if (right <= left || bottom <= top) continue
    const whole = convex && wellInside(corners, left, top, right, bottom)
    for (let y = top; y < bottom; y += 1) {
      for (let x = left; x < right; x += 1) {
        const hx = x + 0.5
        const hy = y + 0.5
        const clipped = whole ? 1 : clipCover(hx, hy, corners)
        if (clipped <= 0) continue
        const cover = ellipseCover(hx, hy, placed) * clipped
        if (cover <= 0) continue
        const falloff = brushFalloff(
          Math.hypot((hx - placed.x) / rx, (hy - placed.y) / ry),
          draw.hardness,
        )
        const source = nearestLevel(draw.flow * falloff)
        const alpha = nearestLevel(source * nearestLevel(cover))
        blendOver(
          target.pixels,
          (y * target.width + x) * CHANNELS,
          draw.colour,
          alpha,
        )
      }
    }
  }
}

/** The box the dabs `from` up to `to` reach, in the painting's pixels. */
function dabsReach(
  numbers: ArrayLike<number>,
  from: number,
  to: number,
  area: Box,
): Box | undefined {
  let reach: Box | undefined
  for (let dab = from; dab < to; dab += 1) {
    const at = dab * DAB_NUMBERS
    const x = (numbers[at] ?? 0) + area.left
    const y = (numbers[at + 1] ?? 0) + area.top
    const rx = (numbers[at + 2] ?? 0) + QUAD_MARGIN
    const ry = (numbers[at + 3] ?? 0) + QUAD_MARGIN
    const left = Math.floor(x - rx)
    const top = Math.floor(y - ry)
    const right = Math.ceil(x + rx)
    const bottom = Math.ceil(y + ry)
    reach =
      reach === undefined
        ? { left, top, right, bottom }
        : {
            left: Math.min(reach.left, left),
            top: Math.min(reach.top, top),
            right: Math.max(reach.right, right),
            bottom: Math.max(reach.bottom, bottom),
          }
  }
  return reach
}

function contains(outer: Box, inner: Box): boolean {
  return (
    outer.left <= inner.left &&
    outer.top <= inner.top &&
    outer.right >= inner.right &&
    outer.bottom >= inner.bottom
  )
}

/** Copies what `from` has inside `into`'s box. */
function copyOver(from: DabPixels, into: DabPixels): void {
  const left = Math.max(from.box.left, into.box.left)
  const top = Math.max(from.box.top, into.box.top)
  const right = Math.min(from.box.right, into.box.right)
  const bottom = Math.min(from.box.bottom, into.box.bottom)
  if (right <= left || bottom <= top) return
  for (let y = top; y < bottom; y += 1) {
    const start =
      ((y - from.box.top) * from.width + (left - from.box.left)) * CHANNELS
    const end = start + (right - left) * CHANNELS
    into.pixels.set(
      from.pixels.subarray(start, end),
      ((y - into.box.top) * into.width + (left - into.box.left)) * CHANNELS,
    )
  }
}

/** The dabs of a stroke being drawn that stay from one move to the next, drawn once, and how many of them are. */
interface KeptDabs {
  look: string
  drawn: number
  dabs: DabPixels
}

const KEPT = new WeakMap<object, Map<string, KeptDabs>>()

/** What decides how a stroke's dabs look, besides where they are: drawn with another, its kept dabs are drawn again. */
function lookOf(draw: LayDraw, area: Box): string {
  const clip: number[] = []
  for (const [x, y] of clipCorners(draw.clip))
    clip.push(x + area.left, y + area.top)
  return JSON.stringify([draw.colour, draw.hardness, draw.flow, clip])
}

/** The kept dabs of a stroke being drawn at `scale`, with the settled ones drawn: only those settled since the last move are drawn now. */
function keptDabs(
  line: object,
  scale: PaintScale,
  draw: LayDraw,
  area: Box,
): KeptDabs {
  const byScale = KEPT.get(line) ?? new Map<string, KeptDabs>()
  KEPT.set(line, byScale)
  const name = `${scale.x}x${scale.y}`
  const look = lookOf(draw, area)
  const settled = draw.dabs.length / DAB_NUMBERS
  const known = byScale.get(name)
  const kept =
    known !== undefined && known.look === look && known.drawn <= settled
      ? known
      : {
          look,
          drawn: 0,
          dabs: emptyDabs({ left: 0, top: 0, right: 0, bottom: 0 }),
        }
  const reach = dabsReach(draw.dabs, kept.drawn, settled, area)
  if (reach !== undefined && !contains(kept.dabs.box, reach)) {
    const grown = emptyDabs(
      kept.drawn === 0
        ? {
            left: reach.left - GROW_SLACK,
            top: reach.top - GROW_SLACK,
            right: reach.right + GROW_SLACK,
            bottom: reach.bottom + GROW_SLACK,
          }
        : {
            left: Math.min(kept.dabs.box.left, reach.left - GROW_SLACK),
            top: Math.min(kept.dabs.box.top, reach.top - GROW_SLACK),
            right: Math.max(kept.dabs.box.right, reach.right + GROW_SLACK),
            bottom: Math.max(kept.dabs.box.bottom, reach.bottom + GROW_SLACK),
          },
    )
    copyOver(kept.dabs, grown)
    kept.dabs = grown
  }
  drawDabRange(draw, draw.dabs, kept.drawn, settled, area, kept.dabs)
  kept.drawn = settled
  byScale.delete(name)
  byScale.set(name, kept)
  for (const oldest of byScale.keys()) {
    if (byScale.size <= SCALES_KEPT) break
    byScale.delete(oldest)
  }
  return kept
}

/** The dabs of a stroke being drawn: those that stay, kept from move to move, the box of the ones among them drawn this move, and the rest after them over the kept ones, over the box they reach. */
export interface LiveDabs {
  kept: DabPixels
  fresh: Box | undefined
  rest: DabPixels | undefined
}

/** A stroke being drawn's dabs (`line` names it), drawing only those settled since the last move and the rest after them. */
export function liveStrokeDabs(
  line: object,
  scale: PaintScale,
  draw: LayDraw,
  area: Box,
): LiveDabs {
  const before = KEPT.get(line)?.get(`${scale.x}x${scale.y}`)
  const settled = draw.dabs.length / DAB_NUMBERS
  const drawnBefore =
    before !== undefined &&
    before.look === lookOf(draw, area) &&
    before.drawn <= settled
      ? before.drawn
      : 0
  const fresh = dabsReach(draw.dabs, drawnBefore, settled, area)
  const kept = keptDabs(line, scale, draw, area).dabs
  const numbers = draw.rest ?? new Float32Array(0)
  const reach = dabsReach(numbers, 0, numbers.length / DAB_NUMBERS, area)
  if (reach === undefined) return { kept, fresh, rest: undefined }
  const rest = emptyDabs(reach)
  copyOver(kept, rest)
  drawDabRange(draw, numbers, 0, numbers.length / DAB_NUMBERS, area, rest)
  return { kept, fresh, rest }
}

/**
 * A stroke's dabs over `target` (their numbers in the pixels of `area`),
 * each blended over the last. A stroke being
 * drawn keeps the dabs that stay from one move to the next (its settled
 * ones) and draws only those after them again, as the engines keep them
 * (decision 43 of the browser preview to-do), so a move of the pen costs the
 * same however long the stroke is.
 */
export function strokeDabs(
  stroke: Stroke,
  draw: LayDraw,
  scale: PaintScale,
  area: Box,
  target: Box,
): DabPixels {
  const dabs = emptyDabs(target)
  const growth = growthOf(stroke)
  const rest = draw.rest ?? new Float32Array(0)
  if (growth === undefined) {
    drawDabRange(draw, draw.dabs, 0, draw.dabs.length / DAB_NUMBERS, area, dabs)
    drawDabRange(draw, rest, 0, rest.length / DAB_NUMBERS, area, dabs)
    return dabs
  }
  copyOver(keptDabs(growth.line, scale, draw, area).dabs, dabs)
  drawDabRange(draw, rest, 0, rest.length / DAB_NUMBERS, area, dabs)
  return dabs
}
