import type { Dab } from '@/features/painting/dabs'
import { svgRounded } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { GrowingNumbers } from '@/features/render-engine/growing-numbers'
import {
  NumbersKey,
  numbersKey,
} from '@/features/render-engine/passes/node-key'

/** A dab's pixels reach this far past its radius, where an edge pixel is partly covered. */
const EDGE_REACH = 1

/** The part of the painting dabs are placed in, at the scale it is drawn at. */
export interface DabPlace {
  scale: PaintScale
  area: Box
}

/** What is known of numbers `PlacedDabs` gave: their name, and the growing list they belong to. */
interface Placed {
  name: string
  line: string
}

const PLACED = new WeakMap<Float32Array, Placed>()
/** The names of other numbers, worked out once for each array. */
const NAMED = new WeakMap<Float32Array, string>()

/** Numbers each growing list, for `dabsLine`. */
const LINES = { made: 0 }

/** The name of dabs a draw carries, as `numbersKey` names them: for those `PlacedDabs` gave, worked out as they grew, so the dabs of a long stroke are not read again at every move of the pen. */
export function dabsName(dabs: Float32Array<ArrayBuffer>): string {
  const placed = PLACED.get(dabs)
  if (placed !== undefined) return placed.name
  const known = NAMED.get(dabs)
  if (known !== undefined) return known
  const name = numbersKey(dabs)
  NAMED.set(dabs, name)
  return name
}

/** The growing list dabs a draw carries belong to: the same for every change of a stroke being drawn at one place, whose dabs only ever have more added, so a later change can be sent without the ones before (decision 43). Other dabs are a list of their own, named by what they are. */
export function dabsLine(dabs: Float32Array<ArrayBuffer>): string {
  return PLACED.get(dabs)?.line ?? dabsName(dabs)
}

/**
 * The dabs of a growing list that reach one part of the painting, where a
 * stroke's SVG puts them (`stroke-svg.ts`), in that part's pixels: each
 * dab's middle and its radii. A dab is placed once: `settled` places the
 * ones added to the list since it was last asked, so a stroke being drawn
 * places only its new dabs at each move of the pen (decision 43 of the
 * browser preview to-do). It gives the numbers in place, the same array
 * when nothing new reaches the part, and never changes numbers it gave; so
 * a part the pen is far from costs nothing at a move, and the part under
 * it is not copied. Making new numbers for every part at every move had
 * the page collect its garbage for a quarter of a second in a long stroke.
 */
export class PlacedDabs {
  readonly #placed = new GrowingNumbers()
  /** Room for the dabs after the list, used again at each change. */
  readonly #rest = new GrowingNumbers()
  readonly #name = new NumbersKey()
  readonly #line = PlacedDabs.#nextLine()
  #seen = 0
  #given: Float32Array<ArrayBuffer> | undefined

  static #nextLine(): string {
    LINES.made += 1
    return `line-${LINES.made}`
  }

  constructor(
    /** The list, which only ever has dabs added at its end. */
    readonly source: ReadonlyArray<Dab>,
    private readonly place: DabPlace,
  ) {}

  /** The numbers of the list's dabs that reach the part. */
  settled(): Float32Array<ArrayBuffer> {
    const from = this.#placed.used
    for (; this.#seen < this.source.length; this.#seen += 1) {
      const dab = this.source[this.#seen]
      if (dab !== undefined) this.#add(dab, this.#placed)
    }
    if (this.#given !== undefined && this.#placed.used === from) {
      return this.#given
    }
    const given = this.#placed.view()
    this.#name.add(given.subarray(from))
    PLACED.set(given, { name: this.#name.name(), line: this.#line })
    this.#given = given
    return given
  }

  /** The numbers of `rest`'s dabs that reach the part: dabs after the list, placed for one change only. */
  rest(rest: ReadonlyArray<Dab>): Float32Array<ArrayBuffer> {
    this.#rest.cut(0)
    for (const dab of rest) this.#add(dab, this.#rest)
    return this.#rest.view().slice()
  }

  #add([x, y, radius]: Dab, into: GrowingNumbers): void {
    const { scale, area } = this.place
    const centreX = svgRounded(x) * scale.x - area.left
    const centreY = svgRounded(y) * scale.y - area.top
    const radiusX = svgRounded(radius) * scale.x
    const radiusY = svgRounded(radius) * scale.y
    const reachX = radiusX + EDGE_REACH
    const reachY = radiusY + EDGE_REACH
    if (centreX + reachX < 0 || centreX - reachX > area.right - area.left)
      return
    if (centreY + reachY < 0 || centreY - reachY > area.bottom - area.top)
      return
    into.add([centreX, centreY, radiusX, radiusY])
  }
}
