import { polygonCoverage } from '@/features/painting/fill-coverage'
import { runsCoverage } from '@/features/painting/runs-coverage'
import type {
  Selection,
  SelectionShape,
  SelectionStep,
} from '@/features/painting/selection'
import { shapeCorners } from '@/features/painting/shapes'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { BYTE_MAX } from '@/lib/numbers'

type Corner = readonly [number, number]

/** Box blurs that together soften as a Gaussian does. */
const BLUR_PASSES = 3
/** A feather's radius over the Gaussian's standard deviation: the edge softens over about the radius each way. */
const RADIUS_PER_SIGMA = 2

/** A grid of shares from 0 to 1 over `box`, in the drawn pixels. */
interface Grid {
  box: Box
  width: number
  height: number
  values: Float32Array
}

/** The widths of the box blurs that make a Gaussian of `sigma` drawn pixels, each odd. */
function blurWidths(sigma: number): number[] {
  if (sigma <= 0) return []
  const ideal = Math.sqrt((12 * sigma * sigma) / BLUR_PASSES + 1)
  let lower = Math.floor(ideal)
  if (lower % 2 === 0) lower -= 1
  const upper = lower + 2
  const lowerCount = Math.round(
    (12 * sigma * sigma -
      BLUR_PASSES * lower * lower -
      4 * BLUR_PASSES * lower -
      3 * BLUR_PASSES) /
      (-4 * lower - 4),
  )
  const widths: number[] = []
  for (let pass = 0; pass < BLUR_PASSES; pass += 1)
    widths.push(pass < lowerCount ? lower : upper)
  return widths
}

function featherSigma(radius: number, scale: number): number {
  return (radius / RADIUS_PER_SIGMA) * scale
}

function growRadius(by: number, scale: number): number {
  return Math.round(Math.abs(by) * scale)
}

/** How far a step reads from each pixel, across and down, in drawn pixels. */
function reachOf(
  step: SelectionStep,
  scale: PaintScale,
): { x: number; y: number } {
  if (step.op === 'grow') {
    return { x: growRadius(step.by, scale.x), y: growRadius(step.by, scale.y) }
  }
  if (step.op !== 'feather') return { x: 0, y: 0 }
  let x = 0
  let y = 0
  for (const width of blurWidths(featherSigma(step.radius, scale.x)))
    x += (width - 1) / 2
  for (const width of blurWidths(featherSigma(step.radius, scale.y)))
    y += (width - 1) / 2
  return { x, y }
}

function emptyGrid(box: Box): Grid {
  const width = box.right - box.left
  const height = box.bottom - box.top
  return { box, width, height, values: new Float32Array(width * height) }
}

function placed(
  corners: ReadonlyArray<Corner>,
  scale: PaintScale,
  box: Box,
): Corner[] {
  const moved: Corner[] = []
  for (const [x, y] of corners)
    moved.push([x * scale.x - box.left, y * scale.y - box.top])
  return moved
}

function shapeShares(
  shape: SelectionShape,
  scale: PaintScale,
  grid: Grid,
): Float32Array {
  if (shape.kind === 'area') return runsCoverage(shape.area, scale, grid.box)
  const corners: ReadonlyArray<Corner> =
    shape.kind === 'lasso'
      ? shape.points
      : shapeCorners(
          shape.kind === 'rectangle'
            ? { kind: 'rectangle', from: shape.from, to: shape.to }
            : { kind: 'ellipse', centre: shape.centre, radii: shape.radii },
        )
  return polygonCoverage(
    placed(corners, scale, grid.box),
    grid.width,
    grid.height,
  )
}

function joined(
  grid: Grid,
  shares: Float32Array,
  mode: 'add' | 'subtract' | 'intersect',
): void {
  const { values } = grid
  for (let index = 0; index < values.length; index += 1) {
    const here = values[index] ?? 0
    const shape = Math.min(1, shares[index] ?? 0)
    if (mode === 'add') values[index] = Math.max(here, shape)
    else if (mode === 'subtract') values[index] = Math.min(here, 1 - shape)
    else values[index] = Math.min(here, shape)
  }
}

/** One box blur along a side, the grid's edge repeated past it. */
function boxBlur(grid: Grid, width: number, across: boolean): void {
  const reach = (width - 1) / 2
  const lines = across ? grid.height : grid.width
  const length = across ? grid.width : grid.height
  const line = new Float32Array(length)
  for (let at = 0; at < lines; at += 1) {
    const index = (step: number): number =>
      across ? at * grid.width + step : step * grid.width + at
    for (let step = 0; step < length; step += 1)
      line[step] = grid.values[index(step)] ?? 0
    let sum = 0
    for (let step = -reach; step <= reach; step += 1)
      sum += line[Math.min(length - 1, Math.max(0, step))] ?? 0
    for (let step = 0; step < length; step += 1) {
      grid.values[index(step)] = sum / width
      const leaving = line[Math.max(0, step - reach)] ?? 0
      const entering = line[Math.min(length - 1, step + reach + 1)] ?? 0
      sum += entering - leaving
    }
  }
}

/** Keeps along a side the largest share within `radius` (to grow), or the smallest (to shrink). */
function spread(
  grid: Grid,
  radius: number,
  across: boolean,
  grow: boolean,
): void {
  if (radius <= 0) return
  const lines = across ? grid.height : grid.width
  const length = across ? grid.width : grid.height
  const line = new Float32Array(length)
  for (let at = 0; at < lines; at += 1) {
    const index = (step: number): number =>
      across ? at * grid.width + step : step * grid.width + at
    for (let step = 0; step < length; step += 1)
      line[step] = grid.values[index(step)] ?? 0
    for (let step = 0; step < length; step += 1) {
      let kept = line[step] ?? 0
      const from = Math.max(0, step - radius)
      const to = Math.min(length - 1, step + radius)
      for (let other = from; other <= to; other += 1) {
        const value = line[other] ?? 0
        kept = grow ? Math.max(kept, value) : Math.min(kept, value)
      }
      grid.values[index(step)] = kept
    }
  }
}

function applyStep(
  grid: Grid,
  step: SelectionStep,
  scale: PaintScale,
  canvas: Float32Array,
): void {
  switch (step.op) {
    case 'shape':
      joined(grid, shapeShares(step.shape, scale, grid), step.mode)
      return
    case 'invert':
      for (let index = 0; index < grid.values.length; index += 1) {
        grid.values[index] = Math.max(
          0,
          Math.min(1, canvas[index] ?? 0) - (grid.values[index] ?? 0),
        )
      }
      return
    case 'feather':
      for (const width of blurWidths(featherSigma(step.radius, scale.x)))
        boxBlur(grid, width, true)
      for (const width of blurWidths(featherSigma(step.radius, scale.y)))
        boxBlur(grid, width, false)
      return
    case 'grow':
      spread(grid, growRadius(step.by, scale.x), true, step.by > 0)
      spread(grid, growRadius(step.by, scale.y), false, step.by > 0)
  }
}

/**
 * How much a selection covers each pixel of `box` at `scale` (the layer's
 * own size to the size it is drawn at), from 0 to 255, for the server and
 * both browser engines alike (decision 41 of the painting to-do). Its steps
 * are worked out in order over the box widened by how far they read, so a
 * part of the layer gives the same numbers whichever box it is asked for in.
 * `clip` is the part of the layer over the canvas, which an invert selects
 * within.
 */
export function selectionCoverage(
  selection: Selection,
  clip: ReadonlyArray<Corner>,
  scale: PaintScale,
  box: Box,
): Uint8Array<ArrayBuffer> {
  let marginX = 0
  let marginY = 0
  for (const step of selection.steps) {
    const reach = reachOf(step, scale)
    marginX += reach.x
    marginY += reach.y
  }
  const grid = emptyGrid({
    left: box.left - marginX,
    top: box.top - marginY,
    right: box.right + marginX,
    bottom: box.bottom + marginY,
  })
  const canvas = polygonCoverage(
    placed(clip, scale, grid.box),
    grid.width,
    grid.height,
  )
  for (const step of selection.steps) applyStep(grid, step, scale, canvas)
  const width = box.right - box.left
  const height = box.bottom - box.top
  const coverage = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const share = grid.values[(y + marginY) * grid.width + x + marginX] ?? 0
      coverage[y * width + x] = Math.round(
        Math.min(1, Math.max(0, share)) * BYTE_MAX,
      )
    }
  }
  return coverage
}
