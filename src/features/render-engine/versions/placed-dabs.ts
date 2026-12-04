import type { Dab } from '@/features/painting/dabs'
import { svgRounded } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { DAB_NUMBERS } from '@/features/render-engine/stroke-draws'

/** A dab's pixels reach this far past its radius, where an edge pixel is partly covered. */
const EDGE_REACH = 1
/** How many dabs there is room for at first; the room doubles when it runs out. */
const FIRST_ROOM = 64

/** The part of the painting dabs are placed in, at the scale it is drawn at. */
export interface DabPlace {
  scale: PaintScale
  area: Box
}

/**
 * The dabs of a growing list that reach one part of the painting, where a
 * stroke's SVG puts them (`stroke-svg.ts`), in that part's pixels: each
 * dab's middle and its radii. A dab is placed once: `with` places the ones
 * added to the list since it was last asked, so a stroke being drawn places
 * only its new dabs at each move of the pen (decision 43 of the browser
 * preview to-do).
 */
export class PlacedDabs {
  #numbers = new Float32Array(FIRST_ROOM * DAB_NUMBERS)
  #used = 0
  #seen = 0

  constructor(
    /** The list, which only ever has dabs added at its end. */
    readonly source: ReadonlyArray<Dab>,
    private readonly place: DabPlace,
  ) {}

  /** The numbers of the list's dabs that reach the part, then those of `rest`, which are placed for this once. */
  with(rest: ReadonlyArray<Dab>): Float32Array<ArrayBuffer> {
    this.#catchUp()
    const after = new PlacedDabs(rest, this.place)
    after.#catchUp()
    const numbers = new Float32Array(this.#used + after.#used)
    numbers.set(this.#numbers.subarray(0, this.#used))
    numbers.set(after.#numbers.subarray(0, after.#used), this.#used)
    return numbers
  }

  #catchUp(): void {
    for (; this.#seen < this.source.length; this.#seen += 1) {
      const dab = this.source[this.#seen]
      if (dab !== undefined) this.#add(dab)
    }
  }

  #add([x, y, radius]: Dab): void {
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
    if (this.#used + DAB_NUMBERS > this.#numbers.length) {
      const roomier = new Float32Array(this.#numbers.length * 2)
      roomier.set(this.#numbers)
      this.#numbers = roomier
    }
    this.#numbers.set([centreX, centreY, radiusX, radiusY], this.#used)
    this.#used += DAB_NUMBERS
  }
}
