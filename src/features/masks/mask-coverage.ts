import type { Mask, MaskGradient, MaskStep } from '@/features/masks/mask'
import {
  ALPHA,
  CHANNELS,
  greyAt,
  imageShares,
} from '@/features/masks/mask-image'
import type { MaskPixels } from '@/features/masks/mask-image'
import {
  applyCurves,
  applyDensity,
  applyLevels,
} from '@/features/masks/mask-tones'
import {
  blurReach,
  emptyGrid,
  gaussianBlur,
  gridBytes,
  joined,
  polygonShares,
  widened,
} from '@/features/painting/coverage-grid'
import type { Grid } from '@/features/painting/coverage-grid'
import {
  NO_LOADED_INPUTS,
  applySelectionStep,
  selectionStepReach,
} from '@/features/painting/selection-coverage'
import type { LoadedMaskInputs } from '@/features/painting/selection-coverage'
import { isSelectionStep } from '@/features/painting/selection'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import type { Size } from '@/features/pipeline/layer-geometry'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

export type { MaskPixels } from '@/features/masks/mask-image'

/** The mask's painting drawn at the scale asked for: RGBA bytes, alpha not multiplied in, its top left corner at `left`, `top` in drawn pixels. */
export interface MaskPainting extends MaskPixels {
  left: number
  top: number
}

/** What a mask reads besides itself, found by whoever draws it: each image part's decoded library image by source id, and its painting drawn. */
export interface MaskInputs {
  images: ReadonlyMap<string, MaskPixels>
  painting?: MaskPainting
  /** What the masks loaded in it as selections read (masks decision 16); none read anything but themselves when absent. */
  loaded?: LoadedMaskInputs
}

/** A mask that cannot be worked out with the inputs given. */
export class MaskInputError extends Error {
  override readonly name = 'MaskInputError'
}

function stepReach(
  step: MaskStep,
  scale: PaintScale,
): { x: number; y: number } {
  if (isSelectionStep(step)) return selectionStepReach(step, scale)
  if (step.op !== 'blur') return { x: 0, y: 0 }
  return {
    x: blurReach(step.radius * scale.x),
    y: blurReach(step.radius * scale.y),
  }
}

function gradientShares(
  gradient: MaskGradient,
  scale: PaintScale,
  grid: Grid,
): Float32Array {
  const [fromX, fromY] = gradient.from
  const alongX = gradient.to[0] - fromX
  const alongY = gradient.to[1] - fromY
  const lengthSquared = alongX * alongX + alongY * alongY
  const length = Math.sqrt(lengthSquared)
  const shares = new Float32Array(grid.width * grid.height)
  for (let row = 0; row < grid.height; row += 1) {
    const y = (grid.box.top + row + 0.5) / scale.y - fromY
    for (let column = 0; column < grid.width; column += 1) {
      const x = (grid.box.left + column + 0.5) / scale.x - fromX
      const t =
        gradient.type === 'linear'
          ? (x * alongX + y * alongY) / lengthSquared
          : Math.hypot(x, y) / length
      shares[row * grid.width + column] = 1 - Math.min(1, Math.max(0, t))
    }
  }
  return shares
}

function laidPainting(grid: Grid, painting: MaskPainting): void {
  const { values } = grid
  for (let row = 0; row < painting.height; row += 1) {
    const gridRow = painting.top + row - grid.box.top
    if (gridRow < 0 || gridRow >= grid.height) continue
    for (let column = 0; column < painting.width; column += 1) {
      const gridColumn = painting.left + column - grid.box.left
      if (gridColumn < 0 || gridColumn >= grid.width) continue
      const at = (row * painting.width + column) * CHANNELS
      const alpha = (painting.data[at + ALPHA] ?? 0) / BYTE_MAX
      if (alpha === 0) continue
      const grey = greyAt(painting.data, at)
      const index = gridRow * grid.width + gridColumn
      values[index] = (values[index] ?? 0) * (1 - alpha) + grey * alpha
    }
  }
}

interface Work {
  space: Size
  inputs: MaskInputs
  scale: PaintScale
  within: Float32Array
}

function applyMaskStep(grid: Grid, step: MaskStep, work: Work): void {
  const { scale } = work
  if (isSelectionStep(step)) {
    applySelectionStep(
      grid,
      step,
      scale,
      work.within,
      work.inputs.loaded ?? NO_LOADED_INPUTS,
    )
    return
  }
  switch (step.op) {
    case 'gradient':
      joined(
        grid,
        gradientShares(step.gradient, scale, grid),
        step.mode,
        step.strength / PERCENT,
      )
      return
    case 'image': {
      const pixels = work.inputs.images.get(step.image.sourceId)
      if (pixels === undefined)
        throw new MaskInputError(
          `The mask's image ${step.image.sourceId} was not given.`,
        )
      joined(
        grid,
        imageShares(step.image, pixels, work.space, scale, grid),
        step.mode,
        step.strength / PERCENT,
      )
      return
    }
    case 'painting':
      if (work.inputs.painting === undefined)
        throw new MaskInputError("The mask's painting was not given.")
      laidPainting(grid, work.inputs.painting)
      return
    case 'blur':
      gaussianBlur(grid, step.radius * scale.x, step.radius * scale.y)
      return
    case 'levels':
      applyLevels(grid, step)
      return
    case 'curves':
      applyCurves(grid, step.points)
  }
}

/**
 * How much a mask shows at each pixel of `box`, from 0 (hidden) to 255
 * (shown), for the server and both browser engines alike (decision 9).
 * `space` is what the mask lies over, the canvas for a mask layer or a
 * pinned layer mask and the layer for a layer mask, in the mask's own
 * pixels; `scale` is its size to the size it is drawn at. It starts
 * black; its steps are worked out in order over the box widened by how far
 * they read, so a part gives the same numbers whichever box it is asked for
 * in; an invert shows what was hidden within `space`; and its density is
 * applied last.
 */
/** How far the mask's steps read past a pixel, in pixels drawn at `scale`: a change to the mask's parts changes its coverage that far around it. */
export function maskReach(
  mask: Mask,
  scale: PaintScale,
): { x: number; y: number } {
  const reach = { x: 0, y: 0 }
  for (const step of mask.steps) {
    const each = stepReach(step, scale)
    reach.x += each.x
    reach.y += each.y
  }
  return { x: Math.ceil(reach.x) + 1, y: Math.ceil(reach.y) + 1 }
}

export function maskCoverage(
  mask: Mask,
  space: Size,
  inputs: MaskInputs,
  scale: PaintScale,
  box: Box,
): Uint8Array<ArrayBuffer> {
  const margin = { x: 0, y: 0 }
  for (const step of mask.steps) {
    const reach = stepReach(step, scale)
    margin.x += reach.x
    margin.y += reach.y
  }
  const grid = emptyGrid(widened(box, margin))
  const within = polygonShares(
    [
      [0, 0],
      [space.width, 0],
      [space.width, space.height],
      [0, space.height],
    ],
    scale,
    grid,
  )
  const work: Work = { space, inputs, scale, within }
  for (const step of mask.steps) applyMaskStep(grid, step, work)
  applyDensity(grid, mask.density)
  return gridBytes(grid, box, margin)
}
