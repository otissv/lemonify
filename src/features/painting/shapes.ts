import {
  MAX_FILL_CORNERS,
  MAX_STROKE_COORDINATE,
} from '@/features/painting/stroke-limits'
import { z } from 'zod'

/** The most corners a shape is drawn with, so its outline fits in any stroke and in a fill. */
export const MAX_SHAPE_CORNERS = MAX_FILL_CORNERS

/** How far, in layer pixels, a straight edge of a shape drawn as corners may stray from the curve it stands for. */
const TOLERANCE = 0.05
const FEWEST_ELLIPSE_CORNERS = 8
const FULL_TURN = 2 * Math.PI

/** Every kind of shape, in the order the Shape tool offers them. */
export const SHAPE_KINDS = [
  'line',
  'polyline',
  'rectangle',
  'ellipse',
  'curve',
] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

export const NOT_CLOSED =
  'Only a rectangle, an ellipse or a closed polyline can be filled.'

const coordinate = z
  .number()
  .min(-MAX_STROKE_COORDINATE)
  .max(MAX_STROKE_COORDINATE)
const PointSchema = z.tuple([coordinate, coordinate])
export type ShapePoint = z.output<typeof PointSchema>

const radius = z
  .number()
  .positive()
  .max(2 * MAX_STROKE_COORDINATE)

/**
 * A shape in the layer's own coordinates (decisions 3 and 4 of the agent
 * painting to-do), which the core turns into a stroke's points or a fill's
 * outline for the CLI and the website alike.
 */
export const ShapeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('line'),
    from: PointSchema,
    to: PointSchema,
  }),
  z
    .strictObject({
      kind: z.literal('polyline'),
      points: z
        .array(PointSchema)
        .min(2, 'A polyline needs at least two points.')
        .max(
          MAX_SHAPE_CORNERS,
          `A polyline can have at most ${MAX_SHAPE_CORNERS} points.`,
        ),
      /** Whether it goes back to its first point at the end. */
      closed: z.boolean().default(false),
    })
    .refine((shape) => !shape.closed || shape.points.length >= 3, {
      message: 'A closed polyline needs at least three points.',
      path: ['points'],
    }),
  /** A rectangle along the layer's sides, from one corner to the one opposite. */
  z.strictObject({
    kind: z.literal('rectangle'),
    from: PointSchema,
    to: PointSchema,
  }),
  /** An ellipse along the layer's sides: its middle and its radii across and down. */
  z.strictObject({
    kind: z.literal('ellipse'),
    centre: PointSchema,
    radii: z.tuple([radius, radius]),
  }),
  /** A cubic Bézier curve from `from` to `to`, pulled toward its two control points. */
  z.strictObject({
    kind: z.literal('curve'),
    from: PointSchema,
    control1: PointSchema,
    control2: PointSchema,
    to: PointSchema,
  }),
])
export type Shape = z.output<typeof ShapeSchema>

/** Whether a shape encloses an area, so it can be filled. */
export function isClosedShape(shape: Shape): boolean {
  if (shape.kind === 'polyline') return shape.closed
  return shape.kind === 'rectangle' || shape.kind === 'ellipse'
}

function rectangleCorners({
  from,
  to,
}: {
  from: ShapePoint
  to: ShapePoint
}): ShapePoint[] {
  const left = Math.min(from[0], to[0])
  const right = Math.max(from[0], to[0])
  const top = Math.min(from[1], to[1])
  const bottom = Math.max(from[1], to[1])
  return [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ]
}

/** How many corners keep every edge of an ellipse within the tolerance of it, at most `MAX_SHAPE_CORNERS`. */
function ellipseCornerCount(radii: readonly [number, number]): number {
  const largest = Math.max(radii[0], radii[1])
  if (largest <= TOLERANCE) return FEWEST_ELLIPSE_CORNERS
  const step = 2 * Math.acos(1 - TOLERANCE / largest)
  const count = Math.ceil(FULL_TURN / step)
  return Math.min(MAX_SHAPE_CORNERS, Math.max(FEWEST_ELLIPSE_CORNERS, count))
}

function ellipseCorners({
  centre,
  radii,
}: {
  centre: ShapePoint
  radii: readonly [number, number]
}): ShapePoint[] {
  const count = ellipseCornerCount(radii)
  const corners: ShapePoint[] = []
  for (let index = 0; index < count; index += 1) {
    const angle = (FULL_TURN * index) / count
    corners.push([
      centre[0] + radii[0] * Math.cos(angle),
      centre[1] + radii[1] * Math.sin(angle),
    ])
  }
  return corners
}

/** How many straight edges keep a cubic within the tolerance of itself: its error is at most an eighth of its greatest second derivative over the square of the count. */
function curveEdgeCount(points: ReadonlyArray<ShapePoint>): number {
  const [a, b, c, d] = points
  if (a === undefined || b === undefined || c === undefined || d === undefined)
    return 1
  const bend = Math.max(
    Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]),
    Math.hypot(b[0] - 2 * c[0] + d[0], b[1] - 2 * c[1] + d[1]),
  )
  const count = Math.ceil(Math.sqrt((6 * bend) / (8 * TOLERANCE)))
  return Math.min(MAX_SHAPE_CORNERS, Math.max(1, count))
}

function curvePath(shape: Extract<Shape, { kind: 'curve' }>): ShapePoint[] {
  const { from, control1, control2, to } = shape
  const count = curveEdgeCount([from, control1, control2, to])
  const path: ShapePoint[] = [from]
  for (let index = 1; index < count; index += 1) {
    const t = index / count
    const u = 1 - t
    const a = u * u * u
    const b = 3 * u * u * t
    const c = 3 * u * t * t
    const d = t * t * t
    path.push([
      a * from[0] + b * control1[0] + c * control2[0] + d * to[0],
      a * from[1] + b * control1[1] + c * control2[1] + d * to[1],
    ])
  }
  path.push(to)
  return path
}

function closedLoop(corners: ReadonlyArray<ShapePoint>): ShapePoint[] {
  const first = corners[0]
  return first === undefined ? [] : [...corners, first]
}

/** The path a brush follows to draw a shape's outline, in the layer's own coordinates: a closed shape ends where it starts. */
export function shapePath(shape: Shape): ShapePoint[] {
  switch (shape.kind) {
    case 'line':
      return [shape.from, shape.to]
    case 'polyline':
      return shape.closed ? closedLoop(shape.points) : [...shape.points]
    case 'rectangle':
      return closedLoop(rectangleCorners(shape))
    case 'ellipse':
      return closedLoop(ellipseCorners(shape))
    case 'curve':
      return curvePath(shape)
  }
}

/** The corners of a closed shape, each once, which a fill's outline is; refused for a shape that is not closed. */
export function shapeCorners(shape: Shape): ShapePoint[] {
  if (shape.kind === 'rectangle') return rectangleCorners(shape)
  if (shape.kind === 'ellipse') return ellipseCorners(shape)
  if (shape.kind === 'polyline' && shape.closed) return [...shape.points]
  throw new RangeError(NOT_CLOSED)
}
