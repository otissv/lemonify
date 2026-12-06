import { simplifyPoints } from '@/features/painting/simplify-stroke'
import { StrokeSchema, isBrushStroke } from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import { sha256Hex } from '@/lib/sha256'

/** The stroke as it is saved, its fields in the order the schema gives them wherever it was made, so the browser and the server write it alike: a brush stroke's points simplified for its brush size; a fill as it is. */
export function savedStroke(stroke: Stroke): Stroke {
  const parsed = StrokeSchema.parse(stroke)
  if (!isBrushStroke(parsed)) return parsed
  return { ...parsed, points: simplifyPoints(parsed.points, parsed.brush.size) }
}

/**
 * What a saved stroke's digest is the SHA-256 of: the digest of the stroke
 * before it on the layer (empty for the first) and the saved stroke. It names
 * the whole painting up to the stroke by content, as render keys need.
 */
export function strokeDigestText(
  parentDigest: string | undefined,
  saved: Stroke,
): string {
  return `${parentDigest ?? ''}\n${JSON.stringify(saved)}`
}

/** A stroke as the browser adds it to a painting it holds: saved, with its digest after `parent`, as the server stores it. */
export async function paintedStroke(
  stroke: Stroke,
  parent: PaintStroke | undefined,
): Promise<PaintStroke> {
  const saved = savedStroke(stroke)
  return {
    stroke: saved,
    digest: await sha256Hex(strokeDigestText(parent?.digest, saved)),
  }
}
