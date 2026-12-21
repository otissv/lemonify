import { dabsAlong, GrowingDabs } from '@/features/painting/dabs'
import type { Dab, GrownDabs } from '@/features/painting/dabs'
import {
  FEWEST_SMUDGE_DABS,
  workedDabs,
  brushRadii,
} from '@/features/painting/worked-dabs'
import { areaOpacity, isAreaStroke } from '@/features/painting/stroke'
import type {
  AreaStroke,
  BrushStroke,
  SmudgeStroke,
  Stroke,
} from '@/features/painting/stroke'
import { areaPixels } from '@/features/painting/area-paint'
import {
  intersectBoxes,
  strokeBox,
  svgRounded,
  uniteBoxes,
} from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { growthOf } from '@/features/painting/stroke-growth'
import type { StrokeGrowth } from '@/features/painting/stroke-growth'
import {
  StrokeReach,
  SurfaceGrowth,
} from '@/features/render-engine/browser-version'
import type {
  StrokePlace,
  StrokeVersion,
} from '@/features/render-engine/browser-version'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  DAB_NUMBERS,
  StrokeDrawKind,
} from '@/features/render-engine/stroke-draws'
import type {
  FillDraw,
  LayDraw,
  SmudgeDraw,
  StrokeDraw,
} from '@/features/render-engine/stroke-draws'
import { PlacedDabs } from '@/features/render-engine/versions/placed-dabs'
import type { DabPlace } from '@/features/render-engine/versions/placed-dabs'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

const HEX_RADIX = 16

/** How many places one stroke's drawing is kept for: the screen's tiles at a level or two, while the view moves. */
const PLACES_KEPT = 64

/**
 * What is kept of a stroke being drawn from one move of the pen to the next
 * (decision 43 of the browser preview to-do): the dabs along its settled
 * points, and which of them reach each part of the painting it is drawn on.
 */
interface LineDabs {
  size: number
  spacing: number
  dabs: GrowingDabs
  /** By scale and part, the oldest drawn on first. */
  places: Map<string, PlacedDabs>
}

const LINES = new WeakMap<object, LineDabs>()

function lineOf(
  { line }: StrokeGrowth,
  { size, spacing }: BrushStroke['brush'],
): LineDabs {
  const known = LINES.get(line)
  if (known?.size === size && known.spacing === spacing) return known
  const made: LineDabs = {
    size,
    spacing,
    dabs: new GrowingDabs({ size, spacing }),
    places: new Map(),
  }
  LINES.set(line, made)
  return made
}

/** The dabs along a stroke, and how many there were along its settled points when they were worked out: the list of a stroke being drawn goes on growing with the changes after it. */
interface LaidDabs extends GrownDabs {
  count: number
}

/** The dabs of each stroke, worked out once: a stroke never changes, and is drawn again on every region and every frame. */
const LAID_DABS = new WeakMap<BrushStroke, LaidDabs>()

/** The dabs along a stroke: for a stroke being drawn, those of its settled points as they were kept and those after them; for any other, all of them. */
function laidDabs(stroke: BrushStroke): LaidDabs {
  const known = LAID_DABS.get(stroke)
  if (known !== undefined) return known
  const growth = growthOf(stroke)
  const dabs =
    growth === undefined
      ? { settled: dabsAlong(stroke.points, stroke.brush), rest: [] }
      : lineOf(growth, stroke.brush).dabs.along(stroke.points, growth.settled)
  const laid = { ...dabs, count: dabs.settled.length }
  LAID_DABS.set(stroke, laid)
  return laid
}

/**
 * What a stroke version works out for one stroke at one place, kept so a
 * saved stroke is not worked out again on every pointer move: only the
 * stroke being drawn changes. A stroke never changes, so it is the key; the
 * oldest places a stroke was drawn at are let go first.
 */
class StrokeMemo<T> {
  readonly #byStroke = new WeakMap<Stroke, Map<string, { value: T }>>()

  get(stroke: Stroke, place: string, work: () => T): T {
    let places = this.#byStroke.get(stroke)
    if (places === undefined) {
      places = new Map()
      this.#byStroke.set(stroke, places)
    }
    const known = places.get(place)
    if (known !== undefined) return known.value
    const value = work()
    places.set(place, { value })
    for (const oldest of places.keys()) {
      if (places.size <= PLACES_KEPT) break
      places.delete(oldest)
    }
    return value
  }
}

function boxName({ left, top, right, bottom }: Box): string {
  return `${left},${top},${right},${bottom}`
}

function placeName({ scale, area, surface }: StrokePlace): string {
  return `${scale.x}x${scale.y}|${boxName(area)}|${boxName(surface)}`
}

/** The version with what it draws, and the part a stroke works on, worked out once for each stroke and place. */
export function workedOutOnce(version: StrokeVersion): StrokeVersion {
  const draws = new StrokeMemo<StrokeDraw | undefined>()
  const areas = new StrokeMemo<Box | undefined>()
  return {
    ...version,
    workArea: (stroke, scale, surface) =>
      areas.get(stroke, `${scale.x}x${scale.y}|${boxName(surface)}`, () =>
        version.workArea(stroke, scale, surface),
      ),
    draw: (stroke, place) =>
      draws.get(stroke, placeName(place), () => version.draw(stroke, place)),
  }
}

function colourOf(hex: string): [number, number, number] {
  const channel = (at: number): number =>
    Number.parseInt(hex.slice(at, at + 2), HEX_RADIX) / BYTE_MAX
  return [channel(1), channel(3), channel(5)]
}

/** The clip's corners in the pixels of the part drawn, from `left` and `top`, each made by `round` first. */
export function clipIn(
  stroke: Pick<Stroke, 'clip'>,
  scale: PaintScale,
  area: Box,
  round: (value: number) => number,
): number[] {
  const corners: number[] = []
  for (const [x, y] of stroke.clip) {
    corners.push(round(x) * scale.x - area.left, round(y) * scale.y - area.top)
  }
  return corners
}

export function asIs(value: number): number {
  return value
}

/** The dabs of a stroke that reach a part: those that stay in every later change of a stroke being drawn, or all of them for any other, and the rest after them. */
export interface DabsOver {
  dabs: Float32Array<ArrayBuffer>
  rest: Float32Array<ArrayBuffer>
}

/** Every dab of a stroke that reaches the part, placed once into numbers of their own size. */
export function allOver(dabs: ReadonlyArray<Dab>, place: DabPlace): DabsOver {
  return {
    dabs: new PlacedDabs(dabs, place).settled().slice(),
    rest: new Float32Array(0),
  }
}

/** The dabs of a paint or eraser stroke that reach the part drawn, in that part's pixels (`PlacedDabs`). A stroke being drawn places only the dabs it has not placed on the part before, and keeps its settled ones apart from the rest after them, for a change to be sent without the settled ones the engine has (decision 43); a change of it drawn after a later change, whose dabs the kept list has by then, places all its own. */
function dabsOver(stroke: BrushStroke, { scale, area }: StrokePlace): DabsOver {
  const { settled, rest, count } = laidDabs(stroke)
  const growth = growthOf(stroke)
  if (growth === undefined) {
    return allOver([...settled, ...rest], { scale, area })
  }
  if (settled.length !== count) {
    return allOver(dabsAlong(stroke.points, stroke.brush), { scale, area })
  }
  const { places } = lineOf(growth, stroke.brush)
  const name = `${scale.x}x${scale.y}|${boxName(area)}`
  const known = places.get(name)
  const placed =
    known?.source === settled ? known : new PlacedDabs(settled, { scale, area })
  places.delete(name)
  places.set(name, placed)
  for (const oldest of places.keys()) {
    if (places.size <= PLACES_KEPT) break
    places.delete(oldest)
  }
  return { dabs: placed.settled(), rest: placed.rest(rest) }
}

function layVersion(erase: boolean): StrokeVersion {
  return {
    growth: erase ? SurfaceGrowth.Never : SurfaceGrowth.Always,
    reach: StrokeReach.Local,
    box: strokeBox,
    workArea(stroke, scale, surface) {
      const box = strokeBox(stroke, scale)
      return box === undefined ? undefined : intersectBoxes(box, surface)
    },
    draw(stroke, place): LayDraw | undefined {
      if (stroke.tool !== 'paint' && stroke.tool !== 'eraser') {
        throw new RenderPlanError(`A ${stroke.tool} stroke is not laid down.`)
      }
      const { dabs, rest } = dabsOver(stroke, place)
      if (dabs.length === 0 && rest.length === 0) return undefined
      const { hardness, flow, opacity } = stroke.brush
      return {
        kind: StrokeDrawKind.Lay,
        erase,
        colour: stroke.tool === 'paint' ? colourOf(stroke.colour) : [0, 0, 0],
        hardness: hardness / PERCENT,
        flow: flow / PERCENT,
        opacity: opacity / PERCENT,
        clip: clipIn(stroke, place.scale, place.area, svgRounded),
        dabs,
        ...(rest.length === 0 ? {} : { rest }),
      }
    },
  }
}

/** Paint laid over the layer as the server lays it, on the GPU (decision 24). */
export const PAINT_VERSION: StrokeVersion = workedOutOnce(layVersion(false))
/** The eraser taking the layer's image and paint away as the server does, on the GPU. */
export const ERASER_VERSION: StrokeVersion = workedOutOnce(layVersion(true))

function smudgeOf(stroke: Stroke): SmudgeStroke {
  if (stroke.tool !== 'smudge') {
    throw new RenderPlanError(`A ${stroke.tool} stroke is not a smudge.`)
  }
  return stroke
}

/** A smudge's dabs on whole pixels of a painting reaching as far as `surface`, as the server places them, and how far its brush reaches. */
interface PlacedSmudge {
  /** Each dab's middle, x and y, and radii, in the painting's pixels. */
  dabs: ReadonlyArray<readonly [number, number, number, number]>
  reach: readonly [number, number]
}

function placedSmudge(
  stroke: SmudgeStroke,
  scale: PaintScale,
  surface: Box,
): PlacedSmudge {
  const [fullX, fullY] = brushRadii(stroke, scale)
  const dabs = workedDabs(stroke, scale).map(
    ([x, y, radius]) =>
      [
        Math.round(x * scale.x - surface.left) + surface.left,
        Math.round(y * scale.y - surface.top) + surface.top,
        radius * scale.x,
        radius * scale.y,
      ] as const,
  )
  return { dabs, reach: [Math.ceil(fullX), Math.ceil(fullY)] }
}

/** The pixels a placed smudge reads and changes: around its first dab as far as the brush reaches, and around each later one as far as that dab does, on the painting. */
function smudgeArea(placed: PlacedSmudge, surface: Box): Box | undefined {
  const [first, ...later] = placed.dabs
  if (first === undefined || later.length < FEWEST_SMUDGE_DABS - 1) {
    return undefined
  }
  const [reachX, reachY] = placed.reach
  let area: Box = {
    left: first[0] - reachX,
    top: first[1] - reachY,
    right: first[0] + reachX + 1,
    bottom: first[1] + reachY + 1,
  }
  for (const [x, y, radiusX, radiusY] of later) {
    if (radiusX <= 0 || radiusY <= 0) continue
    const nearX = Math.min(reachX, Math.ceil(radiusX))
    const nearY = Math.min(reachY, Math.ceil(radiusY))
    area = uniteBoxes(area, {
      left: x - nearX,
      top: y - nearY,
      right: x + nearX + 1,
      bottom: y + nearY + 1,
    })
  }
  return intersectBoxes(area, surface)
}

/**
 * The smudge drawn as the server's `smudge.ts` draws it, on the GPU
 * (decision 24): its dabs on whole pixels of the painting, the colour it
 * carries kept in float, over the whole part it works on at once.
 */
export const SMUDGE_VERSION: StrokeVersion = workedOutOnce({
  growth: SurfaceGrowth.WhereItMeets,
  reach: StrokeReach.Along,
  box: strokeBox,
  workArea(stroke, scale, surface) {
    return smudgeArea(placedSmudge(smudgeOf(stroke), scale, surface), surface)
  },
  draw(stroke, { scale, area, surface }): SmudgeDraw | undefined {
    const smudge = smudgeOf(stroke)
    const placed = placedSmudge(smudge, scale, surface)
    if (smudgeArea(placed, surface) === undefined) return undefined
    const dabs = new Float32Array(placed.dabs.length * DAB_NUMBERS)
    for (const [index, [x, y, radiusX, radiusY]] of placed.dabs.entries()) {
      dabs.set(
        [x - area.left, y - area.top, radiusX, radiusY],
        index * DAB_NUMBERS,
      )
    }
    return {
      kind: StrokeDrawKind.Smudge,
      keep: smudge.strength / PERCENT,
      hardness: smudge.brush.hardness / PERCENT,
      clip: clipIn(smudge, scale, area, asIs),
      painting: {
        left: surface.left - area.left,
        top: surface.top - area.top,
        right: surface.right - area.left,
        bottom: surface.bottom - area.top,
      },
      reach: [...placed.reach],
      dabs,
    }
  },
})

function areaOf(stroke: Stroke): AreaStroke {
  if (!isAreaStroke(stroke)) {
    throw new RenderPlanError(`A ${stroke.tool} stroke does not cover an area.`)
  }
  return stroke
}

/** Whether any pixel of an area stroke's pixels is covered. */
function covers(pixels: Uint8Array): boolean {
  for (let alpha = 3; alpha < pixels.length; alpha += 4) {
    if ((pixels[alpha] ?? 0) > 0) return true
  }
  return false
}

/** An area stroke's version, growing the painting as `growth` says. */
function areaVersion(
  growth: typeof SurfaceGrowth.Always | typeof SurfaceGrowth.Never,
): StrokeVersion {
  return workedOutOnce({
    growth,
    reach: StrokeReach.Whole,
    box: strokeBox,
    workArea(stroke, scale, surface) {
      const box = strokeBox(stroke, scale)
      return box === undefined ? undefined : intersectBoxes(box, surface)
    },
    draw(stroke, { scale, area }): FillDraw | undefined {
      const painted = areaOf(stroke)
      const pixels = areaPixels(painted, scale, area)
      if (!covers(pixels)) return undefined
      return {
        kind: StrokeDrawKind.Fill,
        opacity: areaOpacity(painted) / PERCENT,
        erase: painted.tool === 'clear',
        pixels,
      }
    },
  })
}

/**
 * A fill, gradient or bucket fill drawn as the server draws it (decision 4 of
 * the agent painting to-do, decisions 34 and 40 of the painting to-do): its
 * pixels worked out by `areaPixels`, the same code the server lays them
 * with, over the whole part it works on, then put on the picture as paint
 * is. It is drawn on its own, as the server lays it in a run of its own.
 */
export const AREA_VERSION: StrokeVersion = areaVersion(SurfaceGrowth.Always)

/** A clear (decision 41 of the painting to-do), taking the picture away as the eraser does over all of its clip; drawn under its selection, it never grows the painting. */
export const CLEAR_VERSION: StrokeVersion = areaVersion(SurfaceGrowth.Never)
