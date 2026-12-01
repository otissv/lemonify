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

/** The canvas's corners, clockwise from the top left, in the layer's own coordinates: what a stroke made now is cut to (decision 3). */
export function canvasClip(
  canvas: Size,
  frame: LayerFrame,
): Array<[number, number]> {
  const corners: Vector[] = [
    { x: 0, y: 0 },
    { x: canvas.width, y: 0 },
    { x: canvas.width, y: canvas.height },
    { x: 0, y: canvas.height },
  ]
  const clip: Array<[number, number]> = []
  for (const corner of corners) {
    const at = canvasToLayer(corner, frame)
    clip.push([at.x + 0, at.y + 0])
  }
  return clip
}
