import type { ShapeSettings } from '@/features/painting/brush-settings'
import type { ShapeStroke } from '@/features/painting/shape-strokes'
import { isClosedShape } from '@/features/painting/shapes'
import type { Shape, ShapeKind, ShapePoint } from '@/features/painting/shapes'

/** How many clicks a curve takes: its start, its two control points and its end. */
const CURVE_CLICKS = 4

/** Whether a shape is drawn by dragging from one point to another, rather than by clicking its points. */
export function isDraggedShape(kind: ShapeKind): boolean {
  return kind === 'line' || kind === 'rectangle' || kind === 'ellipse'
}

/** Whether a shape drawn by clicking takes another point after `count`: a curve stops at four, a polyline goes on until it is finished. */
export function draftTakesMore(kind: ShapeKind, count: number): boolean {
  if (kind === 'curve') return count < CURVE_CLICKS
  return kind === 'polyline'
}

function samePoint(a: ShapePoint, b: ShapePoint): boolean {
  return a[0] === b[0] && a[1] === b[1]
}

function dragged(
  kind: 'line' | 'rectangle' | 'ellipse',
  from: ShapePoint,
  to: ShapePoint,
): Shape | undefined {
  if (kind === 'line')
    return samePoint(from, to) ? undefined : { kind, from, to }
  if (from[0] === to[0] || from[1] === to[1]) return undefined
  if (kind === 'rectangle') return { kind, from, to }
  return {
    kind,
    centre: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
    radii: [Math.abs(to[0] - from[0]) / 2, Math.abs(to[1] - from[1]) / 2],
  }
}

/**
 * The shape the points given so far make, in the layer's own coordinates: a
 * drag's start and end for a line, rectangle or ellipse (an ellipse filling
 * the box they span), the points clicked for a polyline, closed or not, and
 * four clicks for a curve. Undefined while they make none yet.
 */
export function draftShape(
  kind: ShapeKind,
  points: ReadonlyArray<ShapePoint>,
  closed: boolean,
): Shape | undefined {
  if (kind === 'polyline') {
    return points.length >= (closed ? 3 : 2)
      ? { kind, points: [...points], closed }
      : undefined
  }
  if (kind === 'curve') {
    const [from, control1, control2, to] = points
    if (
      from === undefined ||
      control1 === undefined ||
      control2 === undefined ||
      to === undefined
    ) {
      return undefined
    }
    return { kind, from, control1, control2, to }
  }
  const from = points[0]
  const to = points.at(-1)
  if (from === undefined || to === undefined || points.length < 2)
    return undefined
  return dragged(kind, from, to)
}

/** The shape stroke the Shape tool saves for a shape: a fill of a closed shape when Fill is on, else its outline drawn with the tool's own brush. */
export function shapeStrokeOf(
  settings: ShapeSettings,
  shape: Shape,
): ShapeStroke {
  const { colour, opacity } = settings
  if (settings.fill && isClosedShape(shape)) {
    return { tool: 'fill', colour, opacity, shape }
  }
  const { size, hardness, flow, spacing } = settings
  return {
    tool: 'paint',
    colour,
    brush: { size, hardness, opacity, flow, spacing },
    shape,
  }
}
