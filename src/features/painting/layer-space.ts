import type { LayerSettings } from '@/features/pipeline/layer'
import { layerPlacement, layerSize } from '@/features/pipeline/layer-geometry'
import type { Size } from '@/features/pipeline/layer-geometry'
import { isWholeTurn, radians, turnPoint } from '@/lib/angle'

const NATURAL_SCALE = 100

export interface Vector {
  x: number
  y: number
}

/**
 * How a layer sits on the canvas, as painting needs it. Strokes are kept in
 * the layer's own coordinates (decision 4 of the painting to-do): the
 * canvas's, as they would be with the layer at scale 100, unturned and not
 * moved. Moving, scaling or turning the layer then carries its image and
 * painting together, about the middle of its image.
 */
export interface LayerFrame {
  /** The middle of the layer's image in its own coordinates. */
  centre: Vector
  /** The image at scale 100, unturned: the layer's own surface. */
  natural: Size
  /** How much bigger the layer is drawn than in its own coordinates, across and down. */
  scale: Vector
  rotation: number
  /** The image at the size it is drawn. */
  drawn: Size
  /** The drawn image once turned, which is what the anchor places. */
  turned: Size
  /** Where the middle of the image lands on the canvas. */
  placedCentre: Vector
}

/** The size Sharp gives a picture of `size` turned by `rotation` degrees. */
export function turnedSize(size: Size, rotation: number): Size {
  if (isWholeTurn(rotation)) return { width: size.width, height: size.height }
  const angle = radians(rotation)
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  return {
    width: Math.round(size.width * cos + size.height * sin),
    height: Math.round(size.width * sin + size.height * cos),
  }
}

/** The frame of a layer whose image is `image` on `canvas`; an empty layer (no image) is a blank surface the size of the canvas. */
export function layerFrame(
  canvas: Size,
  image: Size | undefined,
  settings: LayerSettings,
): LayerFrame {
  const base = image ?? canvas
  const natural = layerSize(canvas, base, settings.fit, NATURAL_SCALE)
  const corner = layerPlacement(canvas, natural, settings.anchor, 0, 0)
  const drawn = layerSize(canvas, base, settings.fit, settings.scale)
  const turned = turnedSize(drawn, settings.rotation)
  const placed = layerPlacement(
    canvas,
    turned,
    settings.anchor,
    settings.x,
    settings.y,
  )
  return {
    centre: {
      x: corner.left + natural.width / 2,
      y: corner.top + natural.height / 2,
    },
    natural,
    scale: { x: drawn.width / natural.width, y: drawn.height / natural.height },
    rotation: settings.rotation,
    drawn,
    turned,
    placedCentre: {
      x: placed.left + turned.width / 2,
      y: placed.top + turned.height / 2,
    },
  }
}

function turn(vector: Vector, degrees: number): Vector {
  return turnPoint(vector, degrees)
}

/** The frame of the canvas itself, where a point's own coordinates are the canvas's: how a mask that lies over the canvas is drawn on. */
export function canvasFrame(canvas: Size): LayerFrame {
  const centre = { x: canvas.width / 2, y: canvas.height / 2 }
  return {
    centre,
    natural: canvas,
    scale: { x: 1, y: 1 },
    rotation: 0,
    drawn: canvas,
    turned: canvas,
    placedCentre: centre,
  }
}

/** Where a point of the layer's own coordinates is on the canvas. */
export function layerToCanvas(point: Vector, frame: LayerFrame): Vector {
  const turned = turn(
    {
      x: (point.x - frame.centre.x) * frame.scale.x,
      y: (point.y - frame.centre.y) * frame.scale.y,
    },
    frame.rotation,
  )
  return {
    x: frame.placedCentre.x + turned.x,
    y: frame.placedCentre.y + turned.y,
  }
}

/** Where a point of the canvas is in the layer's own coordinates: where a stroke made there is kept. */
export function canvasToLayer(point: Vector, frame: LayerFrame): Vector {
  const back = turn(
    { x: point.x - frame.placedCentre.x, y: point.y - frame.placedCentre.y },
    -frame.rotation,
  )
  return {
    x: frame.centre.x + back.x / frame.scale.x,
    y: frame.centre.y + back.y / frame.scale.y,
  }
}

/** The corners of a rectangle, clockwise from its top left. */
function cornersOf(left: number, top: number, size: Size): Vector[] {
  const right = left + size.width
  const bottom = top + size.height
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ]
}

/** A point with no negative zero, which prints as -0. */
function tidy(point: Vector): Vector {
  return { x: point.x + 0, y: point.y + 0 }
}

/** The canvas's corners, clockwise from the top left, in the layer's own coordinates. */
function canvasCornersInLayer(canvas: Size, frame: LayerFrame): Vector[] {
  const corners: Vector[] = []
  for (const corner of cornersOf(0, 0, canvas)) {
    corners.push(tidy(canvasToLayer(corner, frame)))
  }
  return corners
}

/** The canvas's corners, clockwise from the top left, in the layer's own coordinates: what a stroke made now is cut to (decision 3). */
export function canvasClip(
  canvas: Size,
  frame: LayerFrame,
): Array<[number, number]> {
  const clip: Array<[number, number]> = []
  for (const corner of canvasCornersInLayer(canvas, frame)) {
    clip.push([corner.x, corner.y])
  }
  return clip
}

/** The settings that place a layer on the canvas. */
export type LayerPlacement = Pick<
  LayerSettings,
  'anchor' | 'fit' | 'x' | 'y' | 'scale' | 'rotation'
>

/**
 * Everything needed to turn a canvas point into a point of a layer's own
 * coordinates and back, as `document step coordinates` prints it (decision 1
 * of the agent painting to-do).
 */
export interface LayerCoordinates {
  canvas: Size
  placement: LayerPlacement
  /** The layer's own surface (its image at scale 100, or the canvas for an empty layer) placed on the canvas: its corners in canvas coordinates, clockwise from its own top left. */
  layerCorners: Vector[]
  /** The canvas's corners in the layer's own coordinates, clockwise from the canvas's top left: what a stroke is cut to. */
  canvasCorners: Vector[]
}

/** The coordinates of a layer whose image is `image` on `canvas`; an empty layer (no image) is a blank surface the size of the canvas. */
export function layerCoordinates(
  canvas: Size,
  image: Size | undefined,
  settings: LayerSettings,
): LayerCoordinates {
  const frame = layerFrame(canvas, image, settings)
  const own = cornersOf(
    frame.centre.x - frame.natural.width / 2,
    frame.centre.y - frame.natural.height / 2,
    frame.natural,
  )
  const layerCorners: Vector[] = []
  for (const corner of own)
    layerCorners.push(tidy(layerToCanvas(corner, frame)))
  const { anchor, fit, x, y, scale, rotation } = settings
  return {
    canvas: { width: canvas.width, height: canvas.height },
    placement: { anchor, fit, x, y, scale, rotation },
    layerCorners,
    canvasCorners: canvasCornersInLayer(canvas, frame),
  }
}

/** A picture a layer can be drawn from, by its id and size. */
export interface SizedSource extends Size {
  id: string
}

/** The image a layer is drawn from: none for an empty layer, or not found when its source is gone. */
export type LayerImage =
  | { found: true; image: Size | undefined }
  | { found: false }

/** Looks up the image of the layer showing `sourceId` among a document's sources. */
export function findLayerImage(
  sources: ReadonlyArray<SizedSource>,
  sourceId: string | undefined,
): LayerImage {
  if (sourceId === undefined) return { found: true, image: undefined }
  const source = sources.find(({ id }) => id === sourceId)
  if (source === undefined) return { found: false }
  return { found: true, image: { width: source.width, height: source.height } }
}
