import { canvasToLayer } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import type {
  SelectionShape,
  SelectionShapeMode,
} from '@/features/painting/selection'
import { MAX_FILL_CORNERS } from '@/features/painting/stroke-limits'

interface Vector {
  x: number
  y: number
}

/** The smallest drag, in canvas pixels each way, that makes a shape; less is a click. */
const LEAST_DRAG = 1
const WHOLE_TURN = 360
const ELLIPSE_POINTS = 64

export type DragShapeKind = 'rectangle' | 'ellipse'

function isUnturned(frame: LayerFrame): boolean {
  return frame.rotation % WHOLE_TURN === 0
}

function inLayer(
  points: ReadonlyArray<Vector>,
  frame: LayerFrame,
): Array<[number, number]> {
  const placed: Array<[number, number]> = []
  for (const point of points) {
    const at = canvasToLayer(point, frame)
    placed.push([at.x, at.y])
  }
  return placed
}

function ellipsePoints(centre: Vector, across: number, down: number): Vector[] {
  const points: Vector[] = []
  for (let index = 0; index < ELLIPSE_POINTS; index += 1) {
    const angle = (index / ELLIPSE_POINTS) * 2 * Math.PI
    points.push({
      x: centre.x + across * Math.cos(angle),
      y: centre.y + down * Math.sin(angle),
    })
  }
  return points
}

/**
 * The shape a drag of a marquee from `from` to `to` on the canvas selects,
 * in the layer's own coordinates (decision 41 of the painting to-do): a
 * rectangle or an ellipse on a layer that is not turned, else the same shape
 * as seen on the canvas, as a lasso. None for a drag too small to have a size.
 */
export function dragShape(
  kind: DragShapeKind,
  from: Vector,
  to: Vector,
  frame: LayerFrame,
): SelectionShape | undefined {
  const left = Math.min(from.x, to.x)
  const top = Math.min(from.y, to.y)
  const right = Math.max(from.x, to.x)
  const bottom = Math.max(from.y, to.y)
  if (right - left < LEAST_DRAG || bottom - top < LEAST_DRAG) return undefined
  const centre = { x: (left + right) / 2, y: (top + bottom) / 2 }
  const across = (right - left) / 2
  const down = (bottom - top) / 2
  if (isUnturned(frame)) {
    const [corner, opposite] = inLayer(
      [
        { x: left, y: top },
        { x: right, y: bottom },
      ],
      frame,
    )
    const [middle] = inLayer([centre], frame)
    if (corner === undefined || opposite === undefined || middle === undefined)
      return undefined
    if (kind === 'rectangle')
      return { kind: 'rectangle', from: corner, to: opposite }
    return {
      kind: 'ellipse',
      centre: middle,
      radii: [across / Math.abs(frame.scale.x), down / Math.abs(frame.scale.y)],
    }
  }
  const outline =
    kind === 'rectangle'
      ? [
          { x: left, y: top },
          { x: right, y: top },
          { x: right, y: bottom },
          { x: left, y: bottom },
        ]
      : ellipsePoints(centre, across, down)
  return { kind: 'lasso', points: inLayer(outline, frame) }
}

/** The lasso a path drawn on the canvas selects, in the layer's own coordinates, every so many points kept so it has no more than a selection keeps; none for fewer than three points. */
export function lassoShape(
  path: ReadonlyArray<Vector>,
  frame: LayerFrame,
): SelectionShape | undefined {
  if (path.length < 3) return undefined
  const every = Math.ceil(path.length / MAX_FILL_CORNERS)
  const kept: Vector[] = []
  for (let index = 0; index < path.length; index += every) {
    const point = path[index]
    if (point !== undefined) kept.push(point)
  }
  if (kept.length < 3) return undefined
  return { kind: 'lasso', points: inLayer(kept, frame) }
}

/** How a new shape joins what is selected: Shift adds, Alt subtracts, both intersect, as in Photoshop; with neither, the mode picked in the tool's options. */
export function modeOf(
  keys: { shiftKey: boolean; altKey: boolean },
  picked: SelectionShapeMode,
): SelectionShapeMode {
  if (keys.shiftKey && keys.altKey) return 'intersect'
  if (keys.shiftKey) return 'add'
  if (keys.altKey) return 'subtract'
  return picked
}
