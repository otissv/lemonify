import { z } from 'zod'

import { PictureBase64Schema } from '@/features/ai/picture-base64'

/**
 * What Object removal fills (AI tools decision 18): strokes painted with a
 * brush on the website, rectangles from the command line, both in the pixel
 * layer's own coordinates, where the core takes them. The core turns them
 * into greys of the layer's own pixels with `rasterArea`, the same in the
 * browser and on the server.
 */

/** The widest brush, in the layer's own pixels. */
export const MAX_AREA_RADIUS = 1000
/** The most points in one stroke. */
export const MAX_STROKE_POINTS = 20_000
/** The most strokes, and the most rectangles, in one area. */
export const MAX_AREA_SHAPES = 500
export const NOTHING_TO_REMOVE = 'Paint over what to remove.'

const BYTE_MAX = 255
const HALF = 0.5
const coordinate = z.number().finite()

export const AreaPointSchema = z.strictObject({ x: coordinate, y: coordinate })
export type AreaPoint = z.output<typeof AreaPointSchema>

/** A brush stroke: the brush's radius and the points it went through. */
export const AreaStrokeSchema = z.strictObject({
  radius: z.number().positive().max(MAX_AREA_RADIUS),
  points: z.array(AreaPointSchema).min(1).max(MAX_STROKE_POINTS),
})
export type AreaStroke = z.output<typeof AreaStrokeSchema>

export const AreaRectangleSchema = z.strictObject({
  left: coordinate,
  top: coordinate,
  width: z.number().positive().finite(),
  height: z.number().positive().finite(),
})
export type AreaRectangle = z.output<typeof AreaRectangleSchema>

export const ObjectAreaSchema = z.strictObject({
  strokes: z.array(AreaStrokeSchema).max(MAX_AREA_SHAPES).default([]),
  rectangles: z.array(AreaRectangleSchema).max(MAX_AREA_SHAPES).default([]),
})
export type ObjectArea = z.output<typeof ObjectAreaSchema>

/** A box of whole pixels. */
export interface AreaBox {
  left: number
  top: number
  width: number
  height: number
}

/**
 * The area as a Job carries it: greys of the pixel layer's own pixels in a
 * box of them, from their top left corner, as a PNG.
 */
export const StoredAreaSchema = z.strictObject({
  left: z.number().int().nonnegative(),
  top: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  png: PictureBase64Schema,
})
export type StoredArea = z.output<typeof StoredAreaSchema>

/** The box of whole pixels around every stroke, with its brush, and every rectangle; undefined when there is none. */
export function areaShapesBox(area: ObjectArea): AreaBox | undefined {
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const stroke of area.strokes)
    for (const point of stroke.points) {
      left = Math.min(left, point.x - stroke.radius)
      top = Math.min(top, point.y - stroke.radius)
      right = Math.max(right, point.x + stroke.radius)
      bottom = Math.max(bottom, point.y + stroke.radius)
    }
  for (const rectangle of area.rectangles) {
    left = Math.min(left, rectangle.left)
    top = Math.min(top, rectangle.top)
    right = Math.max(right, rectangle.left + rectangle.width)
    bottom = Math.max(bottom, rectangle.top + rectangle.height)
  }
  if (!Number.isFinite(left)) return undefined
  const box = { left: Math.floor(left), top: Math.floor(top) }
  return {
    ...box,
    width: Math.ceil(right) - box.left,
    height: Math.ceil(bottom) - box.top,
  }
}

function distanceToSegment(
  x: number,
  y: number,
  from: AreaPoint,
  to: AreaPoint,
): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = dx * dx + dy * dy
  const along =
    length === 0
      ? 0
      : Math.min(
          1,
          Math.max(0, ((x - from.x) * dx + (y - from.y) * dy) / length),
        )
  return Math.hypot(x - (from.x + along * dx), y - (from.y + along * dy))
}

function stampSegment(
  greys: Uint8Array,
  box: AreaBox,
  radius: number,
  from: AreaPoint,
  to: AreaPoint,
): void {
  const startX = Math.max(
    0,
    Math.floor(Math.min(from.x, to.x) - radius - box.left),
  )
  const endX = Math.min(
    box.width,
    Math.ceil(Math.max(from.x, to.x) + radius - box.left),
  )
  const startY = Math.max(
    0,
    Math.floor(Math.min(from.y, to.y) - radius - box.top),
  )
  const endY = Math.min(
    box.height,
    Math.ceil(Math.max(from.y, to.y) + radius - box.top),
  )
  for (let y = startY; y < endY; y += 1)
    for (let x = startX; x < endX; x += 1) {
      const distance = distanceToSegment(
        box.left + x + HALF,
        box.top + y + HALF,
        from,
        to,
      )
      const cover = Math.min(1, Math.max(0, radius + HALF - distance))
      const index = y * box.width + x
      greys[index] = Math.max(greys[index] ?? 0, Math.round(cover * BYTE_MAX))
    }
}

function fillRectangle(
  greys: Uint8Array,
  box: AreaBox,
  rectangle: AreaRectangle,
): void {
  const startX = Math.max(0, Math.round(rectangle.left) - box.left)
  const endX = Math.min(
    box.width,
    Math.round(rectangle.left + rectangle.width) - box.left,
  )
  const startY = Math.max(0, Math.round(rectangle.top) - box.top)
  const endY = Math.min(
    box.height,
    Math.round(rectangle.top + rectangle.height) - box.top,
  )
  for (let y = startY; y < endY; y += 1)
    greys.fill(
      BYTE_MAX,
      y * box.width + startX,
      y * box.width + Math.max(startX, endX),
    )
}

/** The area as greys over `box` of the layer's own pixels: full inside it, softened over the brush's last pixel, empty outside. */
export function rasterArea(
  area: ObjectArea,
  box: AreaBox,
): Uint8Array<ArrayBuffer> {
  const greys = new Uint8Array(box.width * box.height)
  for (const stroke of area.strokes) {
    const [first, ...rest] = stroke.points
    if (first === undefined) continue
    let from = first
    stampSegment(greys, box, stroke.radius, from, from)
    for (const to of rest) {
      stampSegment(greys, box, stroke.radius, from, to)
      from = to
    }
  }
  for (const rectangle of area.rectangles) fillRectangle(greys, box, rectangle)
  return greys
}
