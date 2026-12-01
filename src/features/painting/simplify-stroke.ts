import type { StrokePoint } from '@/features/painting/stroke'

/** How far, in layer pixels, simplifying may move a stroke's path. */
export const SIMPLIFY_TOLERANCE = 0.25

/** The most points simplified together. Ramer-Douglas-Peucker takes time in proportion to the square of the points in the worst case, so a long stroke is simplified a window at a time, which keeps that to the window. */
export const SIMPLIFY_WINDOW = 256

const COORDINATE_PLACES = 100
const PRESSURE_PLACES = 1000

function packed(point: StrokePoint): StrokePoint {
  return [
    Math.round(point[0] * COORDINATE_PLACES) / COORDINATE_PLACES,
    Math.round(point[1] * COORDINATE_PLACES) / COORDINATE_PLACES,
    Math.round(point[2] * PRESSURE_PLACES) / PRESSURE_PLACES,
  ]
}

/** The point as the distance test sees it: pressure turned into the change of radius it makes, in pixels. */
function spatial(point: StrokePoint, radius: number): [number, number, number] {
  return [point[0], point[1], point[2] * radius]
}

/** How far `point` is from the segment from `start` to `end`, in three dimensions. */
function distanceToSegment(
  point: [number, number, number],
  start: [number, number, number],
  end: [number, number, number],
): number {
  const along = [end[0] - start[0], end[1] - start[1], end[2] - start[2]]
  const from = [point[0] - start[0], point[1] - start[1], point[2] - start[2]]
  const length =
    (along[0] ?? 0) ** 2 + (along[1] ?? 0) ** 2 + (along[2] ?? 0) ** 2
  const reach =
    length === 0
      ? 0
      : ((from[0] ?? 0) * (along[0] ?? 0) +
          (from[1] ?? 0) * (along[1] ?? 0) +
          (from[2] ?? 0) * (along[2] ?? 0)) /
        length
  const t = Math.max(0, Math.min(1, reach))
  return Math.hypot(
    (from[0] ?? 0) - t * (along[0] ?? 0),
    (from[1] ?? 0) - t * (along[1] ?? 0),
    (from[2] ?? 0) - t * (along[2] ?? 0),
  )
}

/** Marks the points from `from` to `to` that the stroke's shape needs (Ramer-Douglas-Peucker, with an explicit stack so it cannot overflow the call stack). */
function keepShape(
  points: ReadonlyArray<StrokePoint>,
  radius: number,
  kept: Uint8Array,
  from: number,
  to: number,
): void {
  kept[from] = 1
  kept[to] = 1
  const spans: Array<[number, number]> = [[from, to]]
  for (let span = spans.pop(); span !== undefined; span = spans.pop()) {
    const [first, end] = span
    const start = points[first]
    const stop = points[end]
    if (start === undefined || stop === undefined) continue
    const a = spatial(start, radius)
    const b = spatial(stop, radius)
    let farthest = -1
    let distance = SIMPLIFY_TOLERANCE
    for (let index = first + 1; index < end; index += 1) {
      const point = points[index]
      if (point === undefined) continue
      const away = distanceToSegment(spatial(point, radius), a, b)
      if (away > distance) {
        distance = away
        farthest = index
      }
    }
    if (farthest === -1) continue
    kept[farthest] = 1
    spans.push([first, farthest], [farthest, end])
  }
}

/**
 * The stroke's points with those that add nothing to its shape dropped, a
 * window of `SIMPLIFY_WINDOW` points at a time, then packed to hundredths of
 * a pixel and thousandths of pressure. Pressure counts as the change of
 * radius it makes, so a point where the width changes is kept like a corner.
 * No point that is dropped is further than `SIMPLIFY_TOLERANCE` from the
 * path that is kept.
 */
export function simplifyPoints(
  points: ReadonlyArray<StrokePoint>,
  brushSize: number,
): StrokePoint[] {
  const radius = brushSize / 2
  const last = points.length - 1
  if (last < 2) return points.map(packed)
  const kept = new Uint8Array(points.length)
  for (let from = 0; from < last; from += SIMPLIFY_WINDOW) {
    keepShape(
      points,
      radius,
      kept,
      from,
      Math.min(from + SIMPLIFY_WINDOW, last),
    )
  }
  const simplified: StrokePoint[] = []
  for (const [index, point] of points.entries()) {
    if (kept[index] === 1) simplified.push(packed(point))
  }
  return simplified
}
