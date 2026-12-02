import { dabsAlong, MAX_DABS_PER_STROKE } from '@/features/painting/dabs'
import type { Dab } from '@/features/painting/dabs'
import type { SmudgeStroke } from '@/features/painting/stroke'
import type { PaintScale } from '@/features/painting/stroke-geometry'

/**
 * The most pixel visits one smudge may make, counting every pixel of every
 * dab at the size it is drawn: a larger brush or a longer stroke spaces its
 * dabs further apart instead, so a stroke cannot hold a worker or the GPU for
 * long.
 */
export const MAX_SMUDGE_WORK = 40_000_000
/** A smudge needs a dab to pick colour up and at least one to lay it down. */
export const FEWEST_SMUDGE_DABS = 2

/** The brush's radii at full pressure at `scale`, across and down, in pixels. */
export function smudgeRadii(
  stroke: SmudgeStroke,
  scale: PaintScale,
): readonly [number, number] {
  const radius = stroke.brush.size / 2
  return [radius * scale.x, radius * scale.y]
}

/** The most dabs the smudge may use at `scale`, so it stays within `MAX_SMUDGE_WORK`. */
function dabBudget(stroke: SmudgeStroke, scale: PaintScale): number {
  const [rx, ry] = smudgeRadii(stroke, scale)
  const area = Math.max(1, Math.PI * rx * ry)
  return Math.min(
    MAX_DABS_PER_STROKE,
    Math.max(FEWEST_SMUDGE_DABS, Math.floor(MAX_SMUDGE_WORK / area)),
  )
}

/** The dabs a smudge is drawn with at `scale`, in the layer's coordinates, the same on the server and in the browser engines. */
export function smudgeDabs(stroke: SmudgeStroke, scale: PaintScale): Dab[] {
  return dabsAlong(stroke.points, stroke.brush, dabBudget(stroke, scale))
}
