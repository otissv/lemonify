import { maskSourceIds } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { maskIdentity } from '@/features/masks/mask-key'
import { PAINTING_GONE } from '@/features/painting/painting'
import type { Canvas } from '@/features/pipeline/canvas'
import type { ImageLookup } from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PaintStroke, PlanMask } from '@/features/pipeline/plan/plan-steps'
import type { KeyedMaskLayer } from '@/features/pipeline/plan/render-key'

export const MASK_IMAGE_GONE = 'This image is no longer available.'

/** A mask resolved for the engine, and as the render key sees it. */
export interface PlannedMask {
  engine: PlanMask
  identity: KeyedMaskLayer
}

/** The strokes of a mask's painting, or a problem when they are not all stored. */
async function maskPainting(
  mask: Mask,
  painting: (head: string) => Promise<ReadonlyArray<PaintStroke> | undefined>,
): Promise<ReadonlyArray<PaintStroke> | string | undefined> {
  if (mask.painting === undefined) return undefined
  const strokes = await painting(mask.painting.head)
  if (strokes === undefined || strokes.length !== mask.painting.count)
    return PAINTING_GONE
  return strokes
}

/**
 * A mask layer's mask resolved over `canvas`: its library images to files and
 * its painting to its strokes, or the problem that leaves it out. The key names
 * images by content and the painting by the digest of its strokes, so it is the
 * same wherever they are stored and whatever ids a User chose.
 */
export async function planMask(
  mask: Mask,
  canvas: Canvas,
  imageOf: ImageLookup,
  painting: (head: string) => Promise<ReadonlyArray<PaintStroke> | undefined>,
): Promise<PlannedMask | string> {
  const images: Record<string, string> = {}
  const hashes = new Map<string, string>()
  for (const sourceId of maskSourceIds(mask)) {
    const source = await imageOf(sourceId)
    if (source === undefined) return MASK_IMAGE_GONE
    images[sourceId] = source.path
    hashes.set(sourceId, source.contentHash)
  }
  const strokes = await maskPainting(mask, painting)
  if (typeof strokes === 'string') return strokes
  const last = strokes?.at(-1)
  const keyed: Mask =
    last === undefined || strokes === undefined
      ? mask
      : { ...mask, painting: { head: last.digest, count: strokes.length } }
  return {
    engine: {
      kind: 'mask',
      mask,
      space: { width: canvas.width, height: canvas.height },
      images,
      ...(strokes === undefined ? {} : { painting: strokes }),
    },
    identity: {
      kind: PipelineStepKind.MaskLayer,
      mask: maskIdentity(keyed, hashes),
    },
  }
}
