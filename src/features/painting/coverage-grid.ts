import { polygonCoverage } from '@/features/painting/fill-coverage'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { BYTE_MAX } from '@/lib/numbers'

export type Corner = readonly [number, number]

/** Box blurs that together soften as a Gaussian does. */
const BLUR_PASSES = 3

/** A grid of shares from 0 to 1 over `box`, in the drawn pixels, which selections and masks are worked out on. */
export interface Grid {
  box: Box
  width: number
  height: number
  values: Float32Array
}

/** How a shape joins the shares so far. */
export type JoinMode = 'add' | 'subtract' | 'intersect'

export function emptyGrid(box: Box): Grid {
  const width = box.right - box.left
  const height = box.bottom - box.top
  return { box, width, height, values: new Float32Array(width * height) }
}

/** Corners in layer or mask coordinates, moved to the grid's drawn pixels. */
export function placed(
  corners: ReadonlyArray<Corner>,
  scale: PaintScale,
  box: Box,
): Corner[] {
  const moved: Corner[] = []
  for (const [x, y] of corners)
    moved.push([x * scale.x - box.left, y * scale.y - box.top])
  return moved
}

/** How much of each grid pixel a polygon covers. */
export function polygonShares(
  corners: ReadonlyArray<Corner>,
  scale: PaintScale,
  grid: Grid,
): Float32Array {
  return polygonCoverage(
    placed(corners, scale, grid.box),
    grid.width,
    grid.height,
  )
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

/** How far a Gaussian blur of `sigma` drawn pixels reads from each pixel. */
export function blurReach(sigma: number): number {
  let reach = 0
  for (const width of blurWidths(sigma)) reach += (width - 1) / 2
  return reach
}

/** Where each place of one line of the grid, across or down, is in the grid. */
function lineIndex(
  grid: Grid,
  at: number,
  across: boolean,
): (step: number) => number {
  return (step: number): number =>
    across ? at * grid.width + step : step * grid.width + at
}

/** One box blur along a side, the grid's edge repeated past it. */
function boxBlur(grid: Grid, width: number, across: boolean): void {
  const reach = (width - 1) / 2
  const lines = across ? grid.height : grid.width
  const length = across ? grid.width : grid.height
  const line = new Float32Array(length)
  for (let at = 0; at < lines; at += 1) {
    const index = lineIndex(grid, at, across)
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

/** A Gaussian blur of `sigmaX` drawn pixels across and `sigmaY` down, as three box blurs each way. */
export function gaussianBlur(grid: Grid, sigmaX: number, sigmaY: number): void {
  for (const width of blurWidths(sigmaX)) boxBlur(grid, width, true)
  for (const width of blurWidths(sigmaY)) boxBlur(grid, width, false)
}

/** Keeps along a side the largest share within `radius` (to grow), or the smallest (to shrink). */
function spreadAlong(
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
    const index = lineIndex(grid, at, across)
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

/** Moves the edge out (`grow`) or in by whole drawn pixels across and down. */
export function spread(
  grid: Grid,
  radiusX: number,
  radiusY: number,
  grow: boolean,
): void {
  spreadAlong(grid, radiusX, true, grow)
  spreadAlong(grid, radiusY, false, grow)
}

/** Joins a shape's shares to the grid: added, taken away, or kept only where both are; `strength` (0 to 1) moves each value only that part of the way (masks decisions 18 and 19). */
export function joined(
  grid: Grid,
  shares: Float32Array,
  mode: JoinMode,
  strength: number,
): void {
  const { values } = grid
  for (let index = 0; index < values.length; index += 1) {
    const here = values[index] ?? 0
    const shape = Math.min(1, shares[index] ?? 0)
    let full: number
    if (mode === 'add') full = Math.max(here, shape)
    else if (mode === 'subtract') full = Math.min(here, 1 - shape)
    else full = Math.min(here, shape)
    values[index] = here + (full - here) * strength
  }
}

/** What was not covered, within `within` (the space the shares live in). */
export function inverted(grid: Grid, within: Float32Array): void {
  for (let index = 0; index < grid.values.length; index += 1) {
    grid.values[index] = Math.max(
      0,
      Math.min(1, within[index] ?? 0) - (grid.values[index] ?? 0),
    )
  }
}

/** The grid's shares inside `box` (which it surrounds by `margin`), as bytes from 0 to 255. */
export function gridBytes(
  grid: Grid,
  box: Box,
  margin: { x: number; y: number },
): Uint8Array<ArrayBuffer> {
  const width = box.right - box.left
  const height = box.bottom - box.top
  const coverage = new Uint8Array(width * height)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const share = grid.values[(y + margin.y) * grid.width + x + margin.x] ?? 0
      coverage[y * width + x] = Math.round(
        Math.min(1, Math.max(0, share)) * BYTE_MAX,
      )
    }
  }
  return coverage
}

/** `box` widened by `margin` each way. */
export function widened(box: Box, margin: { x: number; y: number }): Box {
  return {
    left: box.left - margin.x,
    top: box.top - margin.y,
    right: box.right + margin.x,
    bottom: box.bottom + margin.y,
  }
}
