import type { SmudgeStroke } from '@/features/painting/stroke'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

import { dabsAlong, MAX_DABS_PER_STROKE } from './dabs.ts'
import type { PaintRaster, PaintScale } from './paint-raster.ts'
import { CHANNELS } from './raw-pixels.ts'

/**
 * The most pixel visits one smudge may make, counting every pixel of every
 * dab at the size it is drawn: a larger brush or a longer stroke spaces its
 * dabs further apart instead, so a stroke cannot hold a worker for long.
 */
export const MAX_SMUDGE_WORK = 40_000_000
/** A smudge needs a dab to pick colour up and at least one to lay it down. */
const FEWEST_DABS = 2
const RED = 0
const GREEN = 1
const BLUE = 2
const ALPHA = 3

type Corner = readonly [number, number]

/** Whether a polygon turns the same way at every corner, so a box with every corner inside it is wholly inside it. */
function isConvex(polygon: ReadonlyArray<Corner>): boolean {
  let sign = 0
  for (let index = 0; index < polygon.length; index += 1) {
    const [ax, ay] = polygon[index] ?? [0, 0]
    const [bx, by] = polygon[(index + 1) % polygon.length] ?? [0, 0]
    const [cx, cy] = polygon[(index + 2) % polygon.length] ?? [0, 0]
    const turn = Math.sign((bx - ax) * (cy - by) - (by - ay) * (cx - bx))
    if (turn === 0) continue
    if (sign === 0) sign = turn
    else if (turn !== sign) return false
  }
  return sign !== 0
}

/** Whether a point is inside a polygon, by counting the edges a ray from it crosses. */
function inside(x: number, y: number, polygon: ReadonlyArray<Corner>): boolean {
  let crossings = false
  for (
    let index = 0, last = polygon.length - 1;
    index < polygon.length;
    last = index, index += 1
  ) {
    const [ax, ay] = polygon[index] ?? [0, 0]
    const [bx, by] = polygon[last] ?? [0, 0]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
      crossings = !crossings
    }
  }
  return crossings
}

function fullRadii(stroke: SmudgeStroke, scale: PaintScale): Corner {
  const radius = stroke.brush.size / 2
  return [radius * scale.x, radius * scale.y]
}

/** The most dabs the smudge may use at `scale`, so it stays within `MAX_SMUDGE_WORK`. */
function dabBudget(stroke: SmudgeStroke, scale: PaintScale): number {
  const [rx, ry] = fullRadii(stroke, scale)
  const area = Math.max(1, Math.PI * rx * ry)
  return Math.min(
    MAX_DABS_PER_STROKE,
    Math.max(FEWEST_DABS, Math.floor(MAX_SMUDGE_WORK / area)),
  )
}

function smudgeDabs(stroke: SmudgeStroke, scale: PaintScale) {
  return dabsAlong(stroke.points, stroke.brush, dabBudget(stroke, scale))
}

/** How many dabs the smudge is drawn with at `scale`. */
export function smudgeDabCount(
  stroke: SmudgeStroke,
  scale: PaintScale,
): number {
  return smudgeDabs(stroke, scale).length
}

/** How much a dab acts at a squared distance from its middle, as a share of its radius: fully inside the hard part, fading to nothing at the edge. */
function falloff(squared: number, hard: number): number {
  if (squared >= 1) return 0
  if (squared <= hard * hard) return 1
  return (1 - Math.sqrt(squared)) / (1 - hard)
}

/** The pixels around a point, as far as `reach` reaches, in a buffer of premultiplied colour: what a smudge picks up at its first dab. Transparent off the raster. */
function pickUp(
  raster: PaintRaster,
  [cx, cy]: Corner,
  [reachX, reachY]: Corner,
): Float32Array {
  const { data, width, height } = raster.image
  const span = 2 * reachX + 1
  const carried = new Float32Array(span * (2 * reachY + 1) * CHANNELS)
  for (let oy = -reachY; oy <= reachY; oy += 1) {
    const y = cy + oy
    if (y < 0 || y >= height) continue
    for (let ox = -reachX; ox <= reachX; ox += 1) {
      const x = cx + ox
      if (x < 0 || x >= width) continue
      const from = (y * width + x) * CHANNELS
      const to = ((oy + reachY) * span + ox + reachX) * CHANNELS
      const alpha = data[from + ALPHA] ?? 0
      const share = alpha / BYTE_MAX
      carried[to + RED] = (data[from + RED] ?? 0) * share
      carried[to + GREEN] = (data[from + GREEN] ?? 0) * share
      carried[to + BLUE] = (data[from + BLUE] ?? 0) * share
      carried[to + ALPHA] = alpha
    }
  }
  return carried
}

function byte(value: number): number {
  return value <= 0 ? 0 : value >= BYTE_MAX ? BYTE_MAX : Math.round(value)
}

/**
 * Smudges the raster in place (section 3 of the painting to-do): the first dab
 * picks up the colour under the brush, and every dab after it lays the
 * colour it carries down, weighted by the brush's falloff, then mixes in
 * what it lands on, keeping `strength` of what it carried. Colours are mixed
 * premultiplied by their alpha, so a see-through area drags transparency
 * rather than black, and only the layer's own pixels are ever read
 * (decisions 2 and 7). Nothing outside the stroke's clip changes. The raster
 * must belong to the caller, since its pixels are changed.
 */
export function smudge(
  raster: PaintRaster,
  stroke: SmudgeStroke,
  scale: PaintScale,
): void {
  const dabs = smudgeDabs(stroke, scale)
  if (dabs.length < FEWEST_DABS) return
  const { data, width, height } = raster.image
  const [fullX, fullY] = fullRadii(stroke, scale)
  const reachX = Math.ceil(fullX)
  const reachY = Math.ceil(fullY)
  const span = 2 * reachX + 1
  const keep = stroke.strength / PERCENT
  const take = 1 - keep
  const hard = stroke.brush.hardness / PERCENT
  const clip = stroke.clip.map(
    ([x, y]): Corner => [x * scale.x - raster.left, y * scale.y - raster.top],
  )
  const convex = isConvex(clip)
  const centres = dabs.map(
    ([x, y, radius]): [number, number, number, number] => [
      Math.round(x * scale.x - raster.left),
      Math.round(y * scale.y - raster.top),
      radius * scale.x,
      radius * scale.y,
    ],
  )
  const [first] = centres
  if (first === undefined) return
  const carried = pickUp(raster, [first[0], first[1]], [reachX, reachY])

  for (const [cx, cy, rx, ry] of centres.slice(1)) {
    if (rx <= 0 || ry <= 0) continue
    const nearX = Math.min(reachX, Math.ceil(rx))
    const nearY = Math.min(reachY, Math.ceil(ry))
    const left = Math.max(-nearX, -cx)
    const right = Math.min(nearX, width - 1 - cx)
    const upper = Math.max(-nearY, -cy)
    const lower = Math.min(nearY, height - 1 - cy)
    if (right < left || lower < upper) continue
    const wholly =
      convex &&
      inside(cx + left + 0.5, cy + upper + 0.5, clip) &&
      inside(cx + right + 0.5, cy + upper + 0.5, clip) &&
      inside(cx + left + 0.5, cy + lower + 0.5, clip) &&
      inside(cx + right + 0.5, cy + lower + 0.5, clip)
    for (let oy = upper; oy <= lower; oy += 1) {
      const y = cy + oy
      const across = oy / ry
      const acrossSquared = across * across
      if (acrossSquared >= 1) continue
      for (let ox = left; ox <= right; ox += 1) {
        const along = ox / rx
        const weight = falloff(along * along + acrossSquared, hard)
        if (weight <= 0) continue
        const x = cx + ox
        if (!wholly && !inside(x + 0.5, y + 0.5, clip)) continue
        const at = ((oy + reachY) * span + ox + reachX) * CHANNELS
        const to = (y * width + x) * CHANNELS
        const alpha = data[to + ALPHA] ?? 0
        const share = alpha / BYTE_MAX
        const red = (data[to + RED] ?? 0) * share
        const green = (data[to + GREEN] ?? 0) * share
        const blue = (data[to + BLUE] ?? 0) * share
        const heldRed = (carried[at + RED] ?? 0) * keep + red * take
        const heldGreen = (carried[at + GREEN] ?? 0) * keep + green * take
        const heldBlue = (carried[at + BLUE] ?? 0) * keep + blue * take
        const heldAlpha = (carried[at + ALPHA] ?? 0) * keep + alpha * take
        carried[at + RED] = heldRed
        carried[at + GREEN] = heldGreen
        carried[at + BLUE] = heldBlue
        carried[at + ALPHA] = heldAlpha
        const outAlpha = alpha + (heldAlpha - alpha) * weight
        if (outAlpha < 0.5) {
          data[to + RED] = 0
          data[to + GREEN] = 0
          data[to + BLUE] = 0
          data[to + ALPHA] = 0
          continue
        }
        const unshare = BYTE_MAX / outAlpha
        data[to + RED] = byte((red + (heldRed - red) * weight) * unshare)
        data[to + GREEN] = byte(
          (green + (heldGreen - green) * weight) * unshare,
        )
        data[to + BLUE] = byte((blue + (heldBlue - blue) * weight) * unshare)
        data[to + ALPHA] = byte(outAlpha)
      }
    }
  }
}
