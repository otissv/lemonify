import { layerFrame } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import type { LayerSettings } from '@/features/pipeline/layer'
import type { Point, Size } from '@/features/pipeline/layer-geometry'
import { renderPainting } from './paint-renderer.ts'
import type {
  PaintCheckpoints,
  PaintRaster,
  PaintStroke,
} from './paint-renderer.ts'
import { TRANSPARENT, fromRaw, toRaw } from './raw-pixels.ts'
import type { RawImage } from './raw-pixels.ts'
import { isWholeTurn, turnPoint } from '@/lib/angle'

/** A painted layer drawn on its own, and where its top left corner goes on the canvas. */
export interface PlacedSurface {
  image: RawImage
  at: Point
}

interface Box extends Point, Size {}

/** Where the layer's image sits in the painting's coordinates at the scale it is drawn at, on whole pixels. */
function imageBox(frame: LayerFrame): Box {
  return {
    left: Math.round(frame.centre.x * frame.scale.x - frame.drawn.width / 2),
    top: Math.round(frame.centre.y * frame.scale.y - frame.drawn.height / 2),
    width: frame.drawn.width,
    height: frame.drawn.height,
  }
}

/** The image sized to its box, as the base the painting acts on. */
async function imageBase(image: RawImage, box: Box): Promise<PaintRaster> {
  const sized = await toRaw(
    fromRaw(image).resize(box.width, box.height, { fit: 'fill' }),
  )
  return { image: sized, left: box.left, top: box.top }
}

/** The surface turned about its middle like Sharp turns a layer, and where a point of it, given from its middle, ends up. */
async function turned(
  surface: RawImage,
  rotation: number,
  fromMiddle: Vector,
): Promise<{ image: RawImage; point: Vector }> {
  if (isWholeTurn(rotation)) {
    return {
      image: surface,
      point: {
        x: surface.width / 2 + fromMiddle.x,
        y: surface.height / 2 + fromMiddle.y,
      },
    }
  }
  const image = await toRaw(
    fromRaw(surface).rotate(rotation, { background: TRANSPARENT }),
  )
  const turnedMiddle = turnPoint(fromMiddle, rotation)
  return {
    image,
    point: {
      x: image.width / 2 + turnedMiddle.x,
      y: image.height / 2 + turnedMiddle.y,
    },
  }
}

/**
 * A painted pixel layer drawn as one surface: its image with the strokes
 * acting on it in order, paint laid over it and the eraser taking image and
 * paint away alike (decisions 11 and 13 of the painting to-do), at the
 * layer's scale, turned, and placed so that the image lands where an
 * unpainted layer's image would. The image file itself is never changed.
 * Paint past the image stays on the surface; the canvas cuts off what hangs
 * over its edge. Undefined when the layer has no image and its painting draws
 * nothing.
 */
export async function paintedSurface(
  canvas: Size,
  image: RawImage | undefined,
  painting: ReadonlyArray<PaintStroke>,
  layer: LayerSettings,
  checkpoints?: PaintCheckpoints,
): Promise<PlacedSurface | undefined> {
  const frame = layerFrame(canvas, image, layer)
  const box = imageBox(frame)
  const base = image === undefined ? undefined : await imageBase(image, box)
  const raster = await renderPainting(painting, frame.scale, {
    checkpoints,
    base,
  })
  if (raster === undefined) return undefined
  const middle = {
    x: box.left - raster.left + box.width / 2 - raster.image.width / 2,
    y: box.top - raster.top + box.height / 2 - raster.image.height / 2,
  }
  const result = await turned(raster.image, layer.rotation, middle)
  return {
    image: result.image,
    at: {
      left: Math.round(frame.placedCentre.x - result.point.x),
      top: Math.round(frame.placedCentre.y - result.point.y),
    },
  }
}

/**
 * A pixel layer's own pixels at full size, in the layer's coordinates: its
 * image at the size its fit gives it at scale 100, with its strokes acting on
 * it, unturned and unplaced, as the paint bucket reads it (decision 40 of the
 * painting to-do). Undefined when the layer has no image and its painting
 * draws nothing.
 */
export async function layerPixels(
  canvas: Size,
  image: RawImage | undefined,
  painting: ReadonlyArray<PaintStroke>,
  layer: LayerSettings,
): Promise<PaintRaster | undefined> {
  const frame = layerFrame(canvas, image, layer)
  const box = {
    left: Math.round(frame.centre.x - frame.natural.width / 2),
    top: Math.round(frame.centre.y - frame.natural.height / 2),
    width: frame.natural.width,
    height: frame.natural.height,
  }
  const base = image === undefined ? undefined : await imageBase(image, box)
  return renderPainting(painting, { x: 1, y: 1 }, { base })
}
