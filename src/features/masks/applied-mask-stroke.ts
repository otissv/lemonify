import { maskOf } from '@/features/masks/mask'
import { PAINTING_GONE } from '@/features/painting/painting'
import { canvasClip, layerFrame } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import { StrokeSchema } from '@/features/painting/stroke'
import type { PlainStroke, Stroke } from '@/features/painting/stroke'
import { MAX_STROKE_COORDINATE } from '@/features/painting/stroke-limits'
import { layerSettingsOf } from '@/features/pipeline/layer'
import type { Size } from '@/features/pipeline/layer-geometry'
import { isPixelLayer, layerKind } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'

import { InvalidChangeError } from '@/features/pipeline/document-change'

/** The whole of a layer's coordinates, so an applied mask reaches every pixel of the layer, on the canvas or past it. */
export const FULL_CLIP: Stroke['clip'] = [
  [-MAX_STROKE_COORDINATE, -MAX_STROKE_COORDINATE],
  [MAX_STROKE_COORDINATE, -MAX_STROKE_COORDINATE],
  [MAX_STROKE_COORDINATE, MAX_STROKE_COORDINATE],
  [-MAX_STROKE_COORDINATE, MAX_STROKE_COORDINATE],
]

/** What making the stroke reads of the document. */
export interface AppliedMaskReads {
  /** The document's strokes from the first up to `head`, or none when they are not all known. */
  strokeChain(head: string): Promise<ReadonlyArray<{ stroke: Stroke }>>
  /** A library image's size, or undefined when it is gone. */
  imageSize(sourceId: string): Promise<Size | undefined>
}

const PLAIN_STROKE = 'A mask painting holds no stroke that applies a mask.'

/**
 * The clear stroke that makes pixel layer `stepId`'s mask permanent (Apply
 * mask, masks decision 15): the mask as it is, its painting's strokes carried
 * whole, the canvas it lies over, and, for a mask pinned to the canvas, where
 * the canvas lay on the layer, so the stroke clears the same pixels the mask
 * hid however the layer moves after. Undefined when the step is no pixel
 * layer with a mask, which the change itself then refuses.
 */
export async function appliedMaskStroke(
  reads: AppliedMaskReads,
  pipeline: Pipeline,
  stepId: string,
  strokeId: string,
): Promise<Stroke | undefined> {
  const step = findStep(pipeline, stepId)?.step
  if (step === undefined || !isPixelLayer(step) || step.mask === undefined)
    return undefined
  const mask = maskOf(step.mask)
  const painting = await maskPainting(reads, mask.painting)
  const canvas = {
    width: pipeline.canvas.width,
    height: pipeline.canvas.height,
  }
  const over = step.mask.pinned
    ? await canvasOnLayer(reads, canvas, step)
    : undefined
  return StrokeSchema.parse({
    tool: 'clear',
    id: strokeId,
    clip: FULL_CLIP,
    mask: {
      mask,
      ...(painting === undefined ? {} : { painting }),
      canvas,
      ...(over === undefined ? {} : { over }),
    },
  })
}

/** The strokes of a mask's painting, first to last, or none when it has none. */
export async function maskPainting(
  reads: AppliedMaskReads,
  painting: { head: string; count: number } | undefined,
): Promise<PlainStroke[] | undefined> {
  if (painting === undefined) return undefined
  const chain = await reads.strokeChain(painting.head)
  if (chain.length !== painting.count)
    throw new InvalidChangeError(PAINTING_GONE)
  const strokes: PlainStroke[] = []
  for (const { stroke } of chain) {
    if (stroke.tool === 'clear' && stroke.mask !== undefined)
      throw new InvalidChangeError(PLAIN_STROKE)
    strokes.push(stroke)
  }
  return strokes
}

/** Where a pixel layer lies on the canvas, as it is placed now. */
export async function pixelLayerFrame(
  reads: AppliedMaskReads,
  canvas: Size,
  step: PixelLayerStep,
): Promise<LayerFrame> {
  const [imageId] = layerKind(step).sourceIds(step)
  const image =
    imageId === undefined ? undefined : await reads.imageSize(imageId)
  return layerFrame(canvas, image, layerSettingsOf(step))
}

/** Four corners, in order, as a stroke's clip holds them. */
export function cornersOf(
  points: ReadonlyArray<readonly [number, number]>,
): Stroke['clip'] {
  const [a, b, c, d] = points
  if (a === undefined || b === undefined || c === undefined || d === undefined)
    throw new Error('A quad has four corners.')
  return [
    [a[0], a[1]],
    [b[0], b[1]],
    [c[0], c[1]],
    [d[0], d[1]],
  ]
}

/** Where the canvas's corners are in the layer's own coordinates, as it is placed now. */
export async function canvasOnLayer(
  reads: AppliedMaskReads,
  canvas: Size,
  step: PixelLayerStep,
): Promise<Stroke['clip']> {
  return cornersOf(
    canvasClip(canvas, await pixelLayerFrame(reads, canvas, step)),
  )
}
