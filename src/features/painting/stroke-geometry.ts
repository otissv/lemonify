import type {
  BrushStroke,
  Stroke,
  StrokePoint,
} from '@/features/painting/stroke'
import type { BucketArea } from '@/features/painting/area-runs'
import { growthOf } from '@/features/painting/stroke-growth'

/** The layer's own size to the size it is drawn at. */
export interface PaintScale {
  x: number
  y: number
}

/** A rectangle of the painting at the scale it is drawn at, in whole pixels, its right and bottom edges past its last pixel. */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** The places a stroke's SVG is written to: hundredths of a layer pixel. */
const SVG_DECIMALS = 100

/** A coordinate or radius as a stroke's SVG writes it, which is where the server draws it. */
export function svgRounded(value: number): number {
  return Math.round(value * SVG_DECIMALS) / SVG_DECIMALS
}

export function uniteBoxes(a: Box | undefined, b: Box): Box {
  if (a === undefined) return b
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  }
}

/** Where two boxes overlap; undefined when they do not, or only touch. */
export function intersectBoxes(a: Box, b: Box): Box | undefined {
  const left = Math.max(a.left, b.left)
  const top = Math.max(a.top, b.top)
  const right = Math.min(a.right, b.right)
  const bottom = Math.min(a.bottom, b.bottom)
  if (right <= left || bottom <= top) return undefined
  return { left, top, right, bottom }
}

/** The box around the points from `from` up to, not including, `to`, each widened by `radius`, united with `box`. */
function boxAround(
  points: ReadonlyArray<StrokePoint>,
  [from, to]: [from: number, to: number],
  radius: number,
  box: Box | undefined,
): Box | undefined {
  let around = box
  for (let index = from; index < to; index += 1) {
    const point = points[index]
    if (point === undefined) continue
    const [x, y] = point
    around = uniteBoxes(around, {
      left: x - radius,
      top: y - radius,
      right: x + radius,
      bottom: y + radius,
    })
  }
  return around
}

/** The box around the settled points of a stroke being drawn, kept from one move of the pen to the next. */
interface SettledPath {
  radius: number
  count: number
  /** The last of those points, as it was given. */
  last: StrokePoint | undefined
  box: Box | undefined
}

const SETTLED_PATHS = new WeakMap<object, SettledPath>()

/**
 * The box around a stroke's path, widened by its brush. For a stroke being
 * drawn the box around its settled points is kept, so a move of the pen
 * looks only at the points after them, however long the stroke is (decision
 * 43 of the browser preview to-do); it is worked out from every point when
 * the brush or the settled points are not the ones it was kept for.
 */
function pathBox(stroke: BrushStroke): Box | undefined {
  const { points } = stroke
  const radius = stroke.brush.size / 2
  const growth = growthOf(stroke)
  if (growth === undefined) {
    return boxAround(points, [0, points.length], radius, undefined)
  }
  const settled = Math.min(Math.max(0, growth.settled), points.length)
  const known = SETTLED_PATHS.get(growth.line)
  const kept =
    known !== undefined &&
    known.radius === radius &&
    known.count <= settled &&
    points[known.count - 1] === known.last
      ? known
      : undefined
  const box = boxAround(points, [kept?.count ?? 0, settled], radius, kept?.box)
  SETTLED_PATHS.set(growth.line, {
    radius,
    count: settled,
    last: points[settled - 1],
    box,
  })
  return boxAround(points, [settled, points.length], radius, box)
}

/** The box around a fill's outline. */
function outlineBox(
  outline: ReadonlyArray<readonly [number, number]>,
): Box | undefined {
  let box: Box | undefined
  for (const [x, y] of outline) {
    box = uniteBoxes(box, { left: x, top: y, right: x, bottom: y })
  }
  return box
}

/** The box around a bucket's area: its runs, from its top row down. */
function runsBox(area: BucketArea): Box | undefined {
  let box: Box | undefined
  for (let index = 0; index < area.rows.length; index += 1) {
    const row = area.rows[index] ?? []
    const first = row[0]
    const last = row[row.length - 1]
    if (first === undefined || last === undefined) continue
    const top = area.top + index
    box = uniteBoxes(box, { left: first, top, right: last, bottom: top + 1 })
  }
  return box
}

/** Where a stroke reaches in the layer's coordinates, before its clip: a brush stroke's path widened by the brush, a fill's outline, a bucket's area, or anywhere for a gradient, which covers all its clip. */
function reachBox(stroke: Stroke): Box | undefined {
  switch (stroke.tool) {
    case 'fill':
      return outlineBox(stroke.outline)
    case 'gradient':
    case 'clear':
      return outlineBox(stroke.clip)
    case 'bucket':
      return runsBox(stroke.area)
    default:
      return pathBox(stroke)
  }
}

/** The pixels a stroke can touch at `scale`: where it reaches, kept inside its clip, on whole pixels. Undefined when that is nothing. */
export function strokeBox(stroke: Stroke, scale: PaintScale): Box | undefined {
  const path = reachBox(stroke)
  let clip: Box | undefined
  for (const [x, y] of stroke.clip) {
    clip = uniteBoxes(clip, { left: x, top: y, right: x, bottom: y })
  }
  if (path === undefined || clip === undefined) return undefined
  const left = Math.floor(Math.max(path.left, clip.left) * scale.x)
  const top = Math.floor(Math.max(path.top, clip.top) * scale.y)
  const right = Math.ceil(Math.min(path.right, clip.right) * scale.x)
  const bottom = Math.ceil(Math.min(path.bottom, clip.bottom) * scale.y)
  if (right <= left || bottom <= top) return undefined
  return { left, top, right, bottom }
}
