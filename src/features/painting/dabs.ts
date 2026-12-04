import type { StrokePoint } from '@/features/painting/stroke'
import { PERCENT } from '@/lib/numbers'

/** The most dabs one stroke is drawn with; a longer stroke spaces them further apart, so a stroke cannot make the server draw without end. */
export const MAX_DABS_PER_STROKE = 20_000
/** The narrowest the brush gets at the lightest pressure, as a share of its size. */
const MIN_PRESSURE = 0.05
/** The smallest gap between dabs, in layer pixels. */
const MIN_SPACING = 0.25

/** One dab of the brush: x and y in the layer's coordinates, and its radius there. */
export type Dab = [x: number, y: number, radius: number]

interface DabShape {
  /** The brush's diameter at full pressure, in layer pixels. */
  size: number
  /** The gap between dabs, as a percentage of the size. */
  spacing: number
}

function dab(point: StrokePoint, radius: number): Dab {
  return [point[0], point[1], radius * Math.max(MIN_PRESSURE, point[2])]
}

/** A straight part of the path, and how far along it the dabs are. */
interface Span {
  from: StrokePoint
  to: StrokePoint
  length: number
  step: number
  radius: number
}

/** Adds the dabs along one span to `placed`, the first as far in as the last span left over (`carried`), and gives what this one leaves over. */
function placeAlong(
  placed: Dab[],
  { from, to, length, step, radius }: Span,
  carried: number,
): number {
  let at = step - carried
  while (at <= length) {
    const t = length === 0 ? 0 : at / length
    placed.push(
      dab(
        [
          from[0] + (to[0] - from[0]) * t,
          from[1] + (to[1] - from[1]) * t,
          from[2] + (to[2] - from[2]) * t,
        ],
        radius,
      ),
    )
    at += step
  }
  return length - (at - step)
}

function spanLength(from: StrokePoint, to: StrokePoint): number {
  return Math.hypot(to[0] - from[0], to[1] - from[1])
}

/** The dabs along a stroke: those of its settled points, which stay as they are however the stroke grows, and those after them. */
export interface GrownDabs {
  settled: ReadonlyArray<Dab>
  rest: ReadonlyArray<Dab>
}

/**
 * The brush's dabs along a path as the path grows, spaced by its spacing,
 * each one's radius following the pressure, and never more than `maxDabs`:
 * a longer path spaces them further apart.
 *
 * The dabs along the points that will not change are placed once and kept,
 * so a move of the pen places only the dabs after them, however long the
 * stroke is (decision 43 of the browser preview to-do). Together they are
 * the dabs placing them all at once gives. A path long enough to space its
 * dabs further apart moves every dab at every move, so there all are placed
 * again.
 */
export class GrowingDabs {
  readonly #radius: number
  readonly #spacing: number
  readonly #maxDabs: number
  #step = 0
  #dabs: Dab[] = []
  /** How many leading points the kept dabs are along, and the last of them, as it was given. */
  #count = 0
  #last: StrokePoint | undefined
  /** The length of the path through those points, and what its last span left over. */
  #length = 0
  #carried = 0

  constructor(
    { size, spacing }: DabShape,
    maxDabs: number = MAX_DABS_PER_STROKE,
  ) {
    this.#radius = size / 2
    this.#spacing = Math.max(MIN_SPACING, (size * spacing) / PERCENT)
    this.#maxDabs = maxDabs
  }

  /**
   * The dabs along the points. The first `settled` of `points` are the same
   * at every later call; when they are not, it starts again.
   */
  along(points: ReadonlyArray<StrokePoint>, settled: number): GrownDabs {
    const upTo = Math.min(Math.max(0, settled), points.length)
    if (
      this.#count > upTo ||
      (this.#count > 0 && points[this.#count - 1] !== this.#last)
    ) {
      this.#startAgain()
    }
    const step = Math.max(
      this.#spacing,
      this.#lengthOf(points) / Math.max(1, this.#maxDabs - 1),
    )
    if (step !== this.#step) {
      this.#startAgain()
      this.#step = step
    }
    this.#settle(points, upTo)
    return { settled: this.#dabs, rest: this.#rest(points) }
  }

  #startAgain(): void {
    this.#dabs = []
    this.#count = 0
    this.#last = undefined
    this.#length = 0
    this.#carried = 0
  }

  /** The length of the whole path, added up from the first point on, the part through the kept points taken as it was added up. */
  #lengthOf(points: ReadonlyArray<StrokePoint>): number {
    let length = this.#length
    for (
      let index = Math.max(1, this.#count);
      index < points.length;
      index += 1
    ) {
      const from = points[index - 1]
      const to = points[index]
      if (from !== undefined && to !== undefined) length += spanLength(from, to)
    }
    return length
  }

  /** Places, once, the dabs along the points up to `upTo`. */
  #settle(points: ReadonlyArray<StrokePoint>, upTo: number): void {
    const first = points[0]
    if (first === undefined || upTo === 0) return
    if (this.#count === 0) {
      this.#dabs.push(dab(first, this.#radius))
      this.#count = 1
    }
    for (let index = this.#count; index < upTo; index += 1) {
      const from = points[index - 1]
      const to = points[index]
      if (from === undefined || to === undefined) continue
      const length = spanLength(from, to)
      this.#carried = placeAlong(
        this.#dabs,
        { from, to, length, step: this.#step, radius: this.#radius },
        this.#carried,
      )
      this.#length += length
    }
    this.#count = upTo
    this.#last = points[upTo - 1]
  }

  /** The dabs along the points after the kept ones, placed at every call. */
  #rest(points: ReadonlyArray<StrokePoint>): Dab[] {
    const rest: Dab[] = []
    const first = points[0]
    if (first === undefined) return rest
    if (this.#count === 0) rest.push(dab(first, this.#radius))
    let carried = this.#carried
    for (
      let index = Math.max(1, this.#count);
      index < points.length;
      index += 1
    ) {
      const from = points[index - 1]
      const to = points[index]
      if (from === undefined || to === undefined) continue
      carried = placeAlong(
        rest,
        {
          from,
          to,
          length: spanLength(from, to),
          step: this.#step,
          radius: this.#radius,
        },
        carried,
      )
    }
    return rest
  }
}

/** The brush's dabs along the path, all at once (`GrowingDabs`). */
export function dabsAlong(
  points: ReadonlyArray<StrokePoint>,
  shape: DabShape,
  maxDabs: number = MAX_DABS_PER_STROKE,
): Dab[] {
  const { settled, rest } = new GrowingDabs(shape, maxDabs).along(
    points,
    points.length,
  )
  return [...settled, ...rest]
}
