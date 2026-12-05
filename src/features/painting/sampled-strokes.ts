import type {
  CloneStroke,
  HealStroke,
  StrokeSampling,
} from '@/features/painting/stroke'
import { strokeBox, uniteBoxes } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'

/** A stroke that copies the layer's own pixels from a source at an offset: a clone or a heal (section 4 of the painting to-do). */
export type SampledStroke = CloneStroke | HealStroke

/** The tools that make those strokes. */
export type SampledTool = SampledStroke['tool']

/** What a new clone or heal stroke samples until it is changed (decision 31): one constant, so the starting choice is easy to change. */
export const DEFAULT_SAMPLING: StrokeSampling = 'before'

/** How many times each level of a heal's solve averages its unknown pixels with their neighbours (decision 32): fixed, so the server and both engines take the same steps and a stroke costs the same however it is drawn. */
export const HEAL_RELAX_PASSES = 6

/**
 * The most pixels a heal's solve works on (decision 32): a larger area is
 * solved on a grid of every second, fourth, ... pixel each way, each the
 * average of the known differences in its block, and the answer is brought
 * back to every pixel bilinearly. The difference a heal fills in is smooth,
 * so a coarser grid loses little, and this keeps a large brush from holding
 * a worker for seconds or filling the GPU's memory with float textures.
 */
export const MAX_HEAL_SOLVE_PIXELS = 65_536

/** How many pixels each way one pixel of a heal's solve stands for over an area of `width` by `height`: 1 while it fits in `MAX_HEAL_SOLVE_PIXELS`, else the smallest power of two that makes it fit. */
export function healSolveStep(width: number, height: number): number {
  let step = 1
  while (
    Math.ceil(width / step) * Math.ceil(height / step) >
    MAX_HEAL_SOLVE_PIXELS
  ) {
    step *= 2
  }
  return step
}

/** A margin of one pixel round a heal's box, all outside the brush, so the solve always has known pixels at its edge. */
export const HEAL_MARGIN = 1

/** The offset from a pixel to the pixel it copies at `scale`, in whole pixels, so a copy moves pixels without resampling them. */
export function sourceOffset(
  stroke: SampledStroke,
  scale: PaintScale,
): readonly [number, number] {
  const [dx, dy] = stroke.offset
  return [Math.round(dx * scale.x), Math.round(dy * scale.y)]
}

/** A box moved by an offset in whole pixels. */
export function shiftedBox(box: Box, [dx, dy]: readonly [number, number]): Box {
  return {
    left: box.left + dx,
    top: box.top + dy,
    right: box.right + dx,
    bottom: box.bottom + dy,
  }
}

/** The box widened by `margin` pixels on every side. */
export function widenedBox(box: Box, margin: number): Box {
  return {
    left: box.left - margin,
    top: box.top - margin,
    right: box.right + margin,
    bottom: box.bottom + margin,
  }
}

/** The pixels a clone or heal reads or changes at `scale`: what its brush covers and its source, with the heal's margin round both. Undefined when the brush covers nothing. */
export function sampledArea(
  stroke: SampledStroke,
  scale: PaintScale,
): Box | undefined {
  const box = strokeBox(stroke, scale)
  if (box === undefined) return undefined
  const covered = widenedBox(box, HEAL_MARGIN)
  return uniteBoxes(covered, shiftedBox(covered, sourceOffset(stroke, scale)))
}
