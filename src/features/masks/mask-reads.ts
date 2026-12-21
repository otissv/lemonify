import { PAINTING_GONE } from '@/features/painting/painting'
import { canvasClip, layerFrame } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import type { Stroke } from '@/features/painting/stroke'
import { layerSettingsOf } from '@/features/pipeline/layer'
import type { Size } from '@/features/pipeline/layer-geometry'
import { layerKind } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'

import { InvalidChangeError } from '@/features/pipeline/document-change'

/** What working out where a mask lies, and what its painting holds, reads of the document. */
export interface MaskReads {
  /** The document's strokes from the first up to `head`, or none when they are not all known. */
  strokeChain(head: string): Promise<ReadonlyArray<{ stroke: Stroke }>>
  /** A library image's size, or undefined when it is gone. */
  imageSize(sourceId: string): Promise<Size | undefined>
}

/** The strokes of a mask's painting, first to last, or none when it has none. */
export async function maskPainting(
  reads: MaskReads,
  painting: { head: string; count: number } | undefined,
): Promise<Stroke[] | undefined> {
  if (painting === undefined) return undefined
  const chain = await reads.strokeChain(painting.head)
  if (chain.length !== painting.count)
    throw new InvalidChangeError(PAINTING_GONE)
  const strokes: Stroke[] = []
  for (const { stroke } of chain) strokes.push(stroke)
  return strokes
}

/** Where a pixel layer lies on the canvas, as it is placed now. */
export async function pixelLayerFrame(
  reads: MaskReads,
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
  reads: MaskReads,
  canvas: Size,
  step: PixelLayerStep,
): Promise<Stroke['clip']> {
  return cornersOf(
    canvasClip(canvas, await pixelLayerFrame(reads, canvas, step)),
  )
}
