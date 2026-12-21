import { maskOf, maskSourceIds } from '@/features/masks/mask'
import type { Mask, StepMask } from '@/features/masks/mask'
import { maskIdentity } from '@/features/masks/mask-key'
import { PAINTING_GONE } from '@/features/painting/painting'
import type { Canvas } from '@/features/pipeline/canvas'
import type { LayerSettings } from '@/features/pipeline/layer'
import type { ImageLookup } from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type {
  PaintStroke,
  PlanMask,
  PlanStepMask,
} from '@/features/pipeline/plan/plan-steps'
import type { KeyedMaskLayer } from '@/features/pipeline/plan/render-key'

export const MASK_IMAGE_GONE = 'This image is no longer available.'

type PaintingLookup = (
  head: string,
) => Promise<ReadonlyArray<PaintStroke> | undefined>

/** A mask layer's mask resolved for the engine, and as the render key sees it. */
export interface PlannedMask {
  engine: PlanMask
  identity: KeyedMaskLayer
}

/** A step's mask resolved for the engine, and as the render key sees it. */
export interface PlannedStepMask {
  engine: PlanStepMask
  identity: unknown
}

interface MaskInputs {
  images: Record<string, string>
  painting: ReadonlyArray<PaintStroke> | undefined
  identity: unknown
}

/** The strokes of a mask's painting, or a problem when they are not all stored. */
async function maskPainting(
  mask: Mask,
  painting: PaintingLookup,
): Promise<ReadonlyArray<PaintStroke> | string | undefined> {
  if (mask.painting === undefined) return undefined
  const strokes = await painting(mask.painting.head)
  if (strokes === undefined || strokes.length !== mask.painting.count)
    return PAINTING_GONE
  return strokes
}

/**
 * What a mask reads, resolved: its library images to files and its painting
 * to its strokes, or the problem that leaves its step out. Its key names
 * images by content and the painting by the digest of its strokes, so it is
 * the same wherever they are stored and whatever ids a User chose.
 */
async function maskInputs(
  mask: Mask,
  imageOf: ImageLookup,
  painting: PaintingLookup,
): Promise<MaskInputs | string> {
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
  return { images, painting: strokes, identity: maskIdentity(keyed, hashes) }
}

/** A mask layer's mask resolved over `canvas`, or the problem that leaves it out. */
export async function planMask(
  mask: Mask,
  canvas: Canvas,
  imageOf: ImageLookup,
  painting: PaintingLookup,
): Promise<PlannedMask | string> {
  const inputs = await maskInputs(mask, imageOf, painting)
  if (typeof inputs === 'string') return inputs
  return {
    engine: {
      kind: 'mask',
      mask,
      space: { width: canvas.width, height: canvas.height },
      images: inputs.images,
      ...(inputs.painting === undefined ? {} : { painting: inputs.painting }),
    },
    identity: { kind: PipelineStepKind.MaskLayer, mask: inputs.identity },
  }
}

/**
 * A step's own mask resolved over `canvas` (masks decisions 3, 5 and 7), or
 * the problem that leaves the step out. `placement` is the layer's, for a
 * layer whose mask is not pinned, so the mask follows the layer.
 */
export async function planStepMask(
  stepMask: StepMask,
  canvas: Canvas,
  placement: LayerSettings | undefined,
  imageOf: ImageLookup,
  painting: PaintingLookup,
): Promise<PlannedStepMask | string> {
  const mask = maskOf(stepMask)
  const inputs = await maskInputs(mask, imageOf, painting)
  if (typeof inputs === 'string') return inputs
  return {
    engine: {
      mask,
      canvas: { width: canvas.width, height: canvas.height },
      images: inputs.images,
      ...(inputs.painting === undefined ? {} : { painting: inputs.painting }),
      ...(placement === undefined ? {} : { placement }),
    },
    identity: { mask: inputs.identity, placement: placement ?? null },
  }
}
