import type { Vector } from '@/features/painting/layer-space'

/**
 * Where a clone or heal copies from (decision 29 of the painting to-do): a
 * point on one layer, in its own coordinates, set with Alt-click or "Set
 * source". With aligned on (decision 30), the offset from the first stroke
 * after it was set is kept, so every later stroke copies from the same
 * distance away; with it off, every stroke starts copying at the point.
 */
export interface CloneSource {
  stepId: string
  point: Vector
  /** The offset the first stroke took, kept while aligned; undefined until then. */
  offset: Vector | undefined
}

/** A source just set at `point` on the layer `stepId`. */
export function chosenSource(stepId: string, point: Vector): CloneSource {
  return { stepId, point, offset: undefined }
}

function between(from: Vector, to: Vector): Vector {
  return { x: to.x - from.x, y: to.y - from.y }
}

/** The offset a stroke starting at `start` copies with, and the source as it is kept after it. */
export function strokeOffset(
  source: CloneSource,
  start: Vector,
  aligned: boolean,
): { offset: Vector; source: CloneSource } {
  if (!aligned) {
    return {
      offset: between(start, source.point),
      source: { ...source, offset: undefined },
    }
  }
  if (source.offset !== undefined) return { offset: source.offset, source }
  const offset = between(start, source.point)
  return { offset, source: { ...source, offset } }
}

/** Where the crosshair shows for a pointer at `pointer`: where the next copy comes from. */
export function crosshairAt(
  source: CloneSource,
  pointer: Vector,
  aligned: boolean,
): Vector {
  if (!aligned || source.offset === undefined) return source.point
  return { x: pointer.x + source.offset.x, y: pointer.y + source.offset.y }
}
