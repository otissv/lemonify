import type { FillStroke } from '@/features/painting/stroke'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { BYTE_MAX } from '@/lib/numbers'

/** Rows sampled in each pixel, as cairo's rasteriser samples them; across each row the cover is measured exactly. */
const ROWS = 15
const CHANNELS = 4
const HEX_RADIX = 16

type Corner = readonly [number, number]

/** One edge of a polygon that is not level, top end first, with the way it winds. */
interface Edge {
  top: number
  bottom: number
  /** Where it is across at its top, and how far across it goes for each step down. */
  x: number
  slope: number
  winding: 1 | -1
}

function edgesOf(corners: ReadonlyArray<Corner>): Edge[] {
  const edges: Edge[] = []
  for (let index = 0; index < corners.length; index += 1) {
    const a = corners[index]
    const b = corners[(index + 1) % corners.length]
    if (a === undefined || b === undefined || a[1] === b[1]) continue
    const [upper, lower] = a[1] < b[1] ? [a, b] : [b, a]
    const slope = (lower[0] - upper[0]) / (lower[1] - upper[1])
    edges.push({
      top: upper[1],
      bottom: lower[1],
      x: upper[0],
      slope,
      winding: a[1] < b[1] ? 1 : -1,
    })
  }
  edges.sort((first, second) => first.top - second.top)
  return edges
}

/** Adds a span of a row, from `from` to `to` across, to the pixels it covers. */
function addSpan(
  row: Float32Array,
  from: number,
  to: number,
  weight: number,
): void {
  const start = Math.max(0, from)
  const end = Math.min(row.length, to)
  if (end <= start) return
  const first = Math.floor(start)
  const last = Math.ceil(end) - 1
  for (let pixel = first; pixel <= last; pixel += 1) {
    const covered = Math.min(end, pixel + 1) - Math.max(start, pixel)
    if (covered > 0) row[pixel] = (row[pixel] ?? 0) + covered * weight
  }
}

/** Where the active edges cross a sample row, in order across, with the way each winds. */
function crossingsAt(
  active: ReadonlyArray<Edge>,
  y: number,
): Array<[number, 1 | -1]> {
  const crossings: Array<[number, 1 | -1]> = []
  for (const edge of active) {
    if (y < edge.top || y >= edge.bottom) continue
    crossings.push([edge.x + (y - edge.top) * edge.slope, edge.winding])
  }
  crossings.sort((first, second) => first[0] - second[0])
  return crossings
}

/** Adds one sample row's covered spans, by the non-zero rule, to the pixel row. */
function coverSampleRow(
  row: Float32Array,
  crossings: ReadonlyArray<[number, 1 | -1]>,
): void {
  let winding = 0
  let spanStart = 0
  for (const [x, turn] of crossings) {
    const before = winding
    winding += turn
    if (before === 0 && winding !== 0) spanStart = x
    else if (before !== 0 && winding === 0) addSpan(row, spanStart, x, 1 / ROWS)
  }
}

/**
 * How much of each pixel of a `width` by `height` picture a polygon covers,
 * from 0 to 1, by the non-zero rule, as cairo's rasteriser covers a path:
 * fifteen sample rows in each pixel, each measured exactly across. The
 * polygon's corners are in the picture's pixels. Edges are kept in a list of
 * those the rows have reached, so a large polygon is not walked for every row.
 */
export function polygonCoverage(
  corners: ReadonlyArray<Corner>,
  width: number,
  height: number,
): Float32Array {
  const coverage = new Float32Array(width * height)
  const edges = edgesOf(corners)
  let next = 0
  let active: Edge[] = []
  for (let y = 0; y < height; y += 1) {
    const row = coverage.subarray(y * width, (y + 1) * width)
    for (let sample = 0; sample < ROWS; sample += 1) {
      const sampleY = y + (sample + 0.5) / ROWS
      while (
        next < edges.length &&
        (edges[next]?.top ?? Number.POSITIVE_INFINITY) <= sampleY
      ) {
        const edge = edges[next]
        if (edge !== undefined) active.push(edge)
        next += 1
      }
      active = active.filter((edge) => edge.bottom > sampleY)
      coverSampleRow(row, crossingsAt(active, sampleY))
    }
  }
  return coverage
}

function placed(
  corners: ReadonlyArray<Corner>,
  scale: PaintScale,
  area: Box,
): Corner[] {
  const moved: Corner[] = []
  for (const [x, y] of corners)
    moved.push([x * scale.x - area.left, y * scale.y - area.top])
  return moved
}

/** How much a fill covers each pixel of `area` at `scale`, from 0 to 255: its outline's cover times its clip's, rounded to a whole level. */
export function fillCoverage(
  stroke: FillStroke,
  scale: PaintScale,
  area: Box,
): Uint8Array {
  const width = area.right - area.left
  const height = area.bottom - area.top
  const outline = polygonCoverage(
    placed(stroke.outline, scale, area),
    width,
    height,
  )
  const clip = polygonCoverage(placed(stroke.clip, scale, area), width, height)
  const coverage = new Uint8Array(width * height)
  for (let index = 0; index < coverage.length; index += 1) {
    const cover =
      Math.min(1, outline[index] ?? 0) * Math.min(1, clip[index] ?? 0)
    coverage[index] = Math.round(cover * BYTE_MAX)
  }
  return coverage
}

/** A colour like #ff8000 as its three channels, 0 to 255. */
export function colourBytes(hex: string): [number, number, number] {
  const channel = (at: number): number =>
    Number.parseInt(hex.slice(at, at + 2), HEX_RADIX)
  return [channel(1), channel(3), channel(5)]
}

/**
 * A fill over `area` as the engines lay it, as `Dab` leaves a paint stroke's
 * dabs: RGBA rows, the colour premultiplied by the coverage, in whole 8-bit
 * levels, before the stroke's opacity.
 */
export function fillPixels(
  stroke: FillStroke,
  scale: PaintScale,
  area: Box,
): Uint8Array<ArrayBuffer> {
  const coverage = fillCoverage(stroke, scale, area)
  const [red, green, blue] = colourBytes(stroke.colour)
  const pixels = new Uint8Array(coverage.length * CHANNELS)
  for (let index = 0; index < coverage.length; index += 1) {
    const alpha = coverage[index] ?? 0
    if (alpha === 0) continue
    pixels.set(
      [
        Math.round((red * alpha) / BYTE_MAX),
        Math.round((green * alpha) / BYTE_MAX),
        Math.round((blue * alpha) / BYTE_MAX),
        alpha,
      ],
      index * CHANNELS,
    )
  }
  return pixels
}
