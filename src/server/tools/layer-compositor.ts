import type { LayerSettings } from '@/features/pipeline/layer'
import { isDefaultBlend } from '@/features/pipeline/step-blend'
import type { StepBlend } from '@/features/pipeline/step-blend'

import {
  layerPlacement,
  layerSize,
  visibleRegion,
} from '@/features/pipeline/layer-geometry'
import type { Point } from '@/features/pipeline/layer-geometry'
import type { PaintCheckpoints, PaintStroke } from './paint-renderer.ts'
import { paintedSurface } from './painted-layer.ts'
import {
  TRANSPARENT,
  composeOnto,
  crop,
  decode,
  fade,
  fromRaw,
  toRaw,
} from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'
import { isWholeTurn } from '@/lib/angle'

export type { RawImage } from './raw-pixels.ts'

/** A layer with its image resolved to a file, and its painting's strokes when it has one. An empty layer has no file. */
export interface EngineLayer extends LayerSettings {
  kind: 'layer'
  path?: string
  /** The painting's strokes, first to last; absent or empty when the layer is not painted. */
  painting?: ReadonlyArray<PaintStroke>
}

async function place(
  image: RawImage,
  width: number,
  height: number,
  rotation: number,
): Promise<RawImage> {
  let pipeline = fromRaw(image).resize(width, height, { fit: 'fill' })
  if (!isWholeTurn(rotation)) {
    pipeline = pipeline.rotate(rotation, { background: TRANSPARENT })
  }
  return toRaw(pipeline)
}

/** Fades the placed layer, cuts it to the canvas and blends it on. */
async function putOn(
  canvas: RawImage,
  placed: RawImage,
  at: Point,
  layer: LayerSettings,
): Promise<RawImage> {
  const visible = visibleRegion(canvas, placed, at.left, at.top)
  if (visible === undefined) return canvas
  const part = await crop(placed, visible.crop)
  fade(part, layer.opacity)
  return composeOnto(canvas, part, visible.at, layer.blend)
}

/**
 * Puts a step's result over the picture as it was before the step, with a
 * blend mode and an opacity. The two are the same size. With the defaults,
 * normal and 100, the result simply replaces the picture.
 */
export async function blendPictures(
  before: RawImage,
  after: RawImage,
  blend: StepBlend,
): Promise<RawImage> {
  if (before.width !== after.width || before.height !== after.height) {
    throw new RangeError(
      'A blend needs a step that keeps the size of the picture.',
    )
  }
  if (isDefaultBlend(blend)) return after
  const faded = { ...after, data: Buffer.from(after.data) }
  fade(faded, blend.opacity)
  return composeOnto(before, faded, { left: 0, top: 0 }, blend.mode)
}

/**
 * Puts a layer over the canvas and answers with the new picture, which is the
 * size of the canvas: what hangs over its edge is cut off. The layer's image
 * is oriented, painted, sized by its fit and scale, turned, faded and then
 * blended by its alpha and blend mode, so transparent parts show what is
 * under them. An empty layer that is not painted draws nothing.
 */
export async function compositeLayer(
  canvas: RawImage,
  layer: EngineLayer,
  checkpoints?: PaintCheckpoints,
): Promise<RawImage> {
  const image = layer.path === undefined ? undefined : await decode(layer.path)
  const painting = layer.painting ?? []
  if (painting.length > 0) {
    const surface = await paintedSurface(
      canvas,
      image,
      painting,
      layer,
      checkpoints,
    )
    if (surface === undefined) return canvas
    return putOn(canvas, surface.image, surface.at, layer)
  }
  if (image === undefined) return canvas
  return compositeImage(canvas, image, layer)
}

/** The same for a picture that is already made, such as an embedded document layer's: put over the canvas with a layer's placement settings. */
export async function compositeImage(
  canvas: RawImage,
  image: RawImage,
  layer: LayerSettings,
): Promise<RawImage> {
  const size = layerSize(canvas, image, layer.fit, layer.scale)
  const placed = await place(image, size.width, size.height, layer.rotation)
  const at = layerPlacement(canvas, placed, layer.anchor, layer.x, layer.y)
  return putOn(canvas, placed, at, layer)
}
