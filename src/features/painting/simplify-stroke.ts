import type { StrokePoint } from '@/features/painting/stroke'

/** How far, in layer pixels, simplifying may move a stroke's path. */
export const SIMPLIFY_TOLERANCE = 0.25

/** The most points one straight part of the simplified path stands for. A part is decided once it ends, so this is the most of a stroke's last points that can still change as it grows. */
export const SIMPLIFY_RUN = 64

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

/** Whether every point between `from` and `to` is within the tolerance of the straight part from one to the other. */
function fits(
  points: ReadonlyArray<StrokePoint>,
  radius: number,
  from: number,
  to: number,
): boolean {
  const start = points[from]
  const stop = points[to]
  if (start === undefined || stop === undefined) return false
  const a = spatial(start, radius)
  const b = spatial(stop, radius)
  for (let index = from + 1; index < to; index += 1) {
    const point = points[index]
    if (point === undefined) continue
    if (distanceToSegment(spatial(point, radius), a, b) > SIMPLIFY_TOLERANCE) {
      return false
    }
  }
  return true
}

/**
 * Goes along the points from the kept point at `anchor`, keeping in
 * `simplified` each point a straight part has to end at: the last one the
 * part reaches with every point it passes within the tolerance, and no more
 * than `SIMPLIFY_RUN` points on. A point is decided by the point after it,
 * so it stops when that would be the one at `limit`, and gives the last
 * point it kept.
 */
function keepAlong(
  simplified: StrokePoint[],
  points: ReadonlyArray<StrokePoint>,
  radius: number,
  [anchor, limit]: [anchor: number, limit: number],
): number {
  let from = anchor
  for (let end = from + 1; end + 1 < limit; end += 1) {
    if (end + 1 - from <= SIMPLIFY_RUN && fits(points, radius, from, end + 1)) {
      continue
    }
    const point = points[end]
    if (point !== undefined) simplified.push(packed(point))
    from = end
  }
  return from
}

/** A stroke's points simplified, and how many of the leading ones stay as they are, the very same points, however the stroke grows. */
export interface SimplifiedPoints {
  points: StrokePoint[]
  settled: number
}

/**
 * Simplifies a stroke's points as the stroke grows: the points that add
 * nothing to its shape are dropped and the rest packed to hundredths of a
 * pixel and thousandths of pressure. Pressure counts as the change of radius
 * it makes, so a point where the width changes is kept like a corner. No
 * point that is dropped is further than `SIMPLIFY_TOLERANCE` from the path
 * that is kept.
 *
 * The points are decided in order, each by the ones up to the point after
 * it and never by a later one. So the path kept so far stays as it is while
 * the stroke grows, and a move of the pen looks only at the stroke's last
 * points, at most `SIMPLIFY_RUN` of them, however long the stroke is
 * (decision 43 of the browser preview to-do). What it gives is what
 * simplifying all the points at once gives.
 */
export class GrowingSimplifier {
  readonly #radius: number
  /** The points kept for good, the last of them the one the path goes on from. */
  #kept: StrokePoint[] = []
  /** Where that last point is among the points given, and the point as it was given. */
  #anchor = 0
  #anchored: StrokePoint | undefined

  constructor(brushSize: number) {
    this.#radius = brushSize / 2
  }

  /**
   * The points simplified. The first `settled` of `points` are the same at
   * every later call, where there are more points after them or the ones
   * after them have changed; when they are not, it starts again.
   */
  simplify(
    points: ReadonlyArray<StrokePoint>,
    settled: number,
  ): SimplifiedPoints {
    const upTo = Math.min(Math.max(0, settled), points.length)
    if (this.#anchor >= upTo || points[this.#anchor] !== this.#anchored) {
      this.#kept = []
      this.#anchor = 0
      this.#anchored = undefined
    }
    this.#settle(points, upTo)
    return { points: this.#withRest(points), settled: this.#kept.length }
  }

  /** Keeps, for good, the points decided by points that will not change. */
  #settle(points: ReadonlyArray<StrokePoint>, upTo: number): void {
    const first = points[0]
    if (first === undefined || upTo === 0) return
    if (this.#anchored === undefined) {
      this.#kept.push(packed(first))
      this.#anchored = first
    }
    this.#anchor = keepAlong(this.#kept, points, this.#radius, [
      this.#anchor,
      upTo,
    ])
    this.#anchored = points[this.#anchor]
  }

  /** The points kept for good with those after them, which are decided at every call, the stroke's last point always among them. */
  #withRest(points: ReadonlyArray<StrokePoint>): StrokePoint[] {
    const simplified = [...this.#kept]
    const first = points[0]
    if (first === undefined) return simplified
    if (this.#anchored === undefined) simplified.push(packed(first))
    const from = keepAlong(simplified, points, this.#radius, [
      this.#anchor,
      points.length,
    ])
    const last = points.at(-1)
    if (last !== undefined && from < points.length - 1) {
      simplified.push(packed(last))
    }
    return simplified
  }
}

/** The stroke's points simplified, all at once (`GrowingSimplifier`). */
export function simplifyPoints(
  points: ReadonlyArray<StrokePoint>,
  brushSize: number,
): StrokePoint[] {
  return new GrowingSimplifier(brushSize).simplify(points, points.length).points
}
