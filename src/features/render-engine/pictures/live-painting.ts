import type { MaskPainting } from '@/features/masks/mask-coverage'
import type { Stroke } from '@/features/painting/stroke'
import { strokeBox, uniteBoxes } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import {
  CHANNELS,
  QUAD_MARGIN,
  nearestLevel,
} from '@/features/render-engine/pictures/dab-cover'
import { liveStrokeDabs } from '@/features/render-engine/pictures/dab-drawing'
import type { DabPixels } from '@/features/render-engine/pictures/dab-drawing'
import {
  bytePixel,
  dabArea,
  drawOf,
  laidStrokes,
  layPixel,
  paintingRaster,
  roundPixel,
} from '@/features/render-engine/pictures/painting-raster'
import type { Canvas } from '@/features/render-engine/pictures/painting-raster'
import {
  PaintingHistory,
  markPainting,
} from '@/features/render-engine/pictures/painting-changes'

/** How many paintings under a stroke being drawn are kept, by what is painted and the scale: the canvas's level and the mask view's. */
const UNDERS_KEPT = 4

/** The painting under a stroke being drawn, laid and not yet rounded, by the digest of the stroke before it and the scale. */
const UNDERS = new Map<string, Canvas | undefined>()

/** The painting with a stroke being drawn on it as it was at the last move, kept so a move works out only the pixels its dabs changed. */
interface LiveState {
  under: string
  box: Box
  width: number
  height: number
  bytes: Uint8Array<ArrayBuffer>
  rest: Box | undefined
}

const STATES = new WeakMap<object, Map<string, LiveState>>()

/** Where each move of a stroke being drawn changed the painting, by the scale and what is painted under it. */
const HISTORIES = new WeakMap<object, Map<string, PaintingHistory>>()

function historyOf(line: object, name: string): PaintingHistory {
  const byName = HISTORIES.get(line) ?? new Map<string, PaintingHistory>()
  HISTORIES.set(line, byName)
  const known = byName.get(name)
  if (known !== undefined) return known
  const made = new PaintingHistory()
  byName.set(name, made)
  return made
}

function underOf(
  saved: ReadonlyArray<Stroke>,
  scale: PaintScale,
  start: MaskPainting,
  name: string,
): Canvas | undefined {
  if (UNDERS.has(name)) {
    const known = UNDERS.get(name)
    UNDERS.delete(name)
    UNDERS.set(name, known)
    return known
  }
  const laid = laidStrokes(saved, scale, start, QUAD_MARGIN + 1)
  UNDERS.set(name, laid)
  for (const oldest of UNDERS.keys()) {
    if (UNDERS.size <= UNDERS_KEPT) break
    UNDERS.delete(oldest)
  }
  return laid
}

function sameBox(a: Box, b: Box): boolean {
  return (
    a.left === b.left &&
    a.top === b.top &&
    a.right === b.right &&
    a.bottom === b.bottom
  )
}

/** The parts of `outer` outside `inner`, which lies within it. */
function outside(outer: Box, inner: Box): Box[] {
  const parts: Box[] = []
  if (inner.top > outer.top) parts.push({ ...outer, bottom: inner.top })
  if (inner.bottom < outer.bottom) parts.push({ ...outer, top: inner.bottom })
  if (inner.left > outer.left)
    parts.push({
      left: outer.left,
      top: inner.top,
      right: inner.left,
      bottom: inner.bottom,
    })
  if (inner.right < outer.right)
    parts.push({
      left: inner.right,
      top: inner.top,
      right: outer.right,
      bottom: inner.bottom,
    })
  return parts
}

function stateOf(
  line: object,
  name: string,
  under: string,
  box: Box,
): { state: LiveState; dirty: Box[] } {
  const byName = STATES.get(line) ?? new Map<string, LiveState>()
  STATES.set(line, byName)
  const width = box.right - box.left
  const height = box.bottom - box.top
  const known = byName.get(name)
  if (known !== undefined && known.under === under && sameBox(known.box, box))
    return { state: known, dirty: [] }
  const state: LiveState = {
    under,
    box,
    width,
    height,
    bytes: new Uint8Array(width * height * CHANNELS),
    rest: known?.under === under ? known.rest : undefined,
  }
  byName.set(name, state)
  if (known === undefined || known.under !== under)
    return { state, dirty: [box] }
  const left = Math.max(known.box.left, box.left)
  const top = Math.max(known.box.top, box.top)
  const right = Math.min(known.box.right, box.right)
  const bottom = Math.min(known.box.bottom, box.bottom)
  if (right <= left || bottom <= top) return { state, dirty: [box] }
  for (let y = top; y < bottom; y += 1) {
    const from =
      ((y - known.box.top) * known.width + (left - known.box.left)) * CHANNELS
    state.bytes.set(
      known.bytes.subarray(from, from + (right - left) * CHANNELS),
      ((y - box.top) * width + (left - box.left)) * CHANNELS,
    )
  }
  return { state, dirty: outside(box, { left, top, right, bottom }) }
}

function dabsAt(
  x: number,
  y: number,
  kept: DabPixels,
  rest: DabPixels | undefined,
): { pixels: Uint8ClampedArray; at: number } | undefined {
  for (const dabs of rest === undefined ? [kept] : [rest, kept]) {
    const { box } = dabs
    if (x < box.left || y < box.top || x >= box.right || y >= box.bottom)
      continue
    return {
      pixels: dabs.pixels,
      at: ((y - box.top) * dabs.width + (x - box.left)) * CHANNELS,
    }
  }
  return undefined
}

/** Works out the pixels of `part` afresh: the painting under them, the stroke's dabs laid on it, rounded, as `paintingRaster` works each out. */
function redraw(
  state: LiveState,
  part: Box,
  under: Canvas | undefined,
  dabs: { kept: DabPixels; rest: DabPixels | undefined },
  opacity: number,
): void {
  const pixel = new Float32Array(CHANNELS)
  const left = Math.max(part.left, state.box.left)
  const top = Math.max(part.top, state.box.top)
  const right = Math.min(part.right, state.box.right)
  const bottom = Math.min(part.bottom, state.box.bottom)
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      pixel.fill(0)
      if (
        under !== undefined &&
        x >= under.box.left &&
        y >= under.box.top &&
        x < under.box.right &&
        y < under.box.bottom
      ) {
        const from =
          ((y - under.box.top) * under.width + (x - under.box.left)) * CHANNELS
        pixel.set(under.pixels.subarray(from, from + CHANNELS))
      }
      const dab = dabsAt(x, y, dabs.kept, dabs.rest)
      if (dab !== undefined) layPixel(pixel, 0, dab.pixels, dab.at, opacity)
      roundPixel(pixel, 0)
      const to =
        ((y - state.box.top) * state.width + (x - state.box.left)) * CHANNELS
      state.bytes.fill(0, to, to + CHANNELS)
      bytePixel(pixel, 0, state.bytes, to)
    }
  }
}

/** The box `paintingRaster` draws the painting over: what is painted before the stroke being drawn, and the stroke. */
function paintedBox(
  saved: ReadonlyArray<Stroke>,
  scale: PaintScale,
  start: MaskPainting,
  area: Box,
): Box {
  let box =
    start.width === 0 || start.height === 0
      ? area
      : uniteBoxes(area, {
          left: start.left,
          top: start.top,
          right: start.left + start.width,
          bottom: start.top + start.height,
        })
  for (const stroke of saved) {
    const each = strokeBox(stroke, scale)
    if (each !== undefined) box = uniteBoxes(box, each)
  }
  return box
}

/**
 * A mask's painting with a stroke being drawn last on it (masks decision
 * 23), the same as `paintingRaster` draws it, worked out at each move of
 * the pen only where the move changed it: the painting under the stroke is
 * laid once, the stroke's settled dabs are kept (`liveStrokeDabs`), and
 * only the pixels its newly drawn dabs and the rest after them reach are
 * worked out again, so a move costs the same however long the stroke and
 * however large the painting. `line` names the stroke being drawn; `under`
 * names what is painted before it, which `saved` laid on `start` is.
 */
export function livePainting(
  saved: ReadonlyArray<Stroke>,
  live: Stroke,
  line: object,
  scale: PaintScale,
  start: MaskPainting,
  under: string,
): MaskPainting {
  const area = strokeBox(live, scale)
  const draw = area === undefined ? undefined : drawOf(live, scale, area)
  if (area === undefined || draw === undefined)
    return paintingRaster([...saved, live], scale, start)
  const name = `${scale.x}x${scale.y}`
  const laid = underOf(saved, scale, start, `${under}@${name}`)
  const dabs = liveStrokeDabs(line, scale, draw, dabArea(live, scale, area))
  const box = paintedBox(saved, scale, start, area)
  const { state, dirty } = stateOf(line, name, under, box)
  for (const part of [dabs.fresh, dabs.rest?.box, state.rest])
    if (part !== undefined) dirty.push(part)
  const opacity = nearestLevel(draw.opacity)
  for (const part of dirty) redraw(state, part, laid, dabs, opacity)
  state.rest = dabs.rest?.box
  const drawn: MaskPainting = {
    left: box.left,
    top: box.top,
    width: state.width,
    height: state.height,
    data: state.bytes.slice(),
  }
  const history = historyOf(line, `${name}|${under}`)
  markPainting(drawn, { history, serial: history.record(dirty), name: '' })
  return drawn
}
