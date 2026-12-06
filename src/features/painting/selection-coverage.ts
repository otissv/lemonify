import {
  blurReach,
  emptyGrid,
  gaussianBlur,
  gridBytes,
  inverted,
  joined,
  polygonShares,
  spread,
  widened,
} from '@/features/painting/coverage-grid'
import type { Corner, Grid } from '@/features/painting/coverage-grid'
import { runsCoverage } from '@/features/painting/runs-coverage'
import type {
  Selection,
  SelectionShape,
  SelectionStep,
} from '@/features/painting/selection'
import { shapeCorners } from '@/features/painting/shapes'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'

/** A feather's radius over the Gaussian's standard deviation: the edge softens over about the radius each way. */
const RADIUS_PER_SIGMA = 2

export function featherSigma(radius: number, scale: number): number {
  return (radius / RADIUS_PER_SIGMA) * scale
}

function growRadius(by: number, scale: number): number {
  return Math.round(Math.abs(by) * scale)
}

/** How far a step reads from each pixel, across and down, in drawn pixels. */
export function selectionStepReach(
  step: SelectionStep,
  scale: PaintScale,
): { x: number; y: number } {
  if (step.op === 'grow') {
    return { x: growRadius(step.by, scale.x), y: growRadius(step.by, scale.y) }
  }
  if (step.op !== 'feather') return { x: 0, y: 0 }
  return {
    x: blurReach(featherSigma(step.radius, scale.x)),
    y: blurReach(featherSigma(step.radius, scale.y)),
  }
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
  return polygonShares(corners, scale, grid)
}

/** Works one selection step on the grid; `within` is what an invert selects within. */
export function applySelectionStep(
  grid: Grid,
  step: SelectionStep,
  scale: PaintScale,
  within: Float32Array,
): void {
  switch (step.op) {
    case 'shape':
      joined(grid, shapeShares(step.shape, scale, grid), step.mode)
      return
    case 'invert':
      inverted(grid, within)
      return
    case 'feather':
      gaussianBlur(
        grid,
        featherSigma(step.radius, scale.x),
        featherSigma(step.radius, scale.y),
      )
      return
    case 'grow':
      spread(
        grid,
        growRadius(step.by, scale.x),
        growRadius(step.by, scale.y),
        step.by > 0,
      )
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
  const margin = { x: 0, y: 0 }
  for (const step of selection.steps) {
    const reach = selectionStepReach(step, scale)
    margin.x += reach.x
    margin.y += reach.y
  }
  const grid = emptyGrid(widened(box, margin))
  const within = polygonShares(clip, scale, grid)
  for (const step of selection.steps)
    applySelectionStep(grid, step, scale, within)
  return gridBytes(grid, box, margin)
}
