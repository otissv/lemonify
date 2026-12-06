import {
  colourBytes,
  fillCoverage,
  polygonCoverage,
} from '@/features/painting/fill-coverage'
import type {
  AreaStroke,
  BucketStroke,
  GradientStroke,
} from '@/features/painting/stroke'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { BYTE_MAX } from '@/lib/numbers'

const CHANNELS = 4
const RGB = 3
const PERCENT = 100

type Corner = readonly [number, number]

/**
 * What an area stroke puts on each pixel of the part drawn: how much it
 * covers it, from 0 to 255, and the colour it puts there, three bytes a
 * pixel, before the stroke's opacity.
 */
export interface AreaPaint {
  coverage: Uint8Array
  colours: Uint8Array
}

function sizeOf(area: Box): { width: number; height: number } {
  return { width: area.right - area.left, height: area.bottom - area.top }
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

/** How much the stroke's clip covers each pixel of the part drawn, from 0 to 1. */
function clipCoverage(
  stroke: AreaStroke,
  scale: PaintScale,
  area: Box,
): Float32Array {
  const { width, height } = sizeOf(area)
  return polygonCoverage(placed(stroke.clip, scale, area), width, height)
}

function toBytes(shares: Float32Array, clip: Float32Array): Uint8Array {
  const coverage = new Uint8Array(shares.length)
  for (let index = 0; index < coverage.length; index += 1) {
    const cover =
      Math.min(1, shares[index] ?? 0) * Math.min(1, clip[index] ?? 0)
    coverage[index] = Math.round(cover * BYTE_MAX)
  }
  return coverage
}

function oneColour(hex: string, pixels: number): Uint8Array {
  const colour = colourBytes(hex)
  const colours = new Uint8Array(pixels * RGB)
  for (let index = 0; index < pixels; index += 1)
    colours.set(colour, index * RGB)
  return colours
}

/** How far along a gradient a point in the layer's coordinates is, from 0 at its start to 1 at its end. */
function gradientShare(stroke: GradientStroke, x: number, y: number): number {
  const [fromX, fromY] = stroke.from
  const acrossX = stroke.to[0] - fromX
  const acrossY = stroke.to[1] - fromY
  const lengthSquared = acrossX * acrossX + acrossY * acrossY
  const share =
    stroke.type === 'linear'
      ? ((x - fromX) * acrossX + (y - fromY) * acrossY) / lengthSquared
      : Math.hypot(x - fromX, y - fromY) / Math.sqrt(lengthSquared)
  return Math.min(1, Math.max(0, share))
}

/** The colour of a gradient at a share along it: the blend of the stops either side, each channel rounded to a whole level. */
function gradientColour(
  stops: ReadonlyArray<{ rgb: [number, number, number]; at: number }>,
  share: number,
): [number, number, number] {
  const at = share * PERCENT
  const first = stops[0]
  if (first === undefined) return [0, 0, 0]
  if (at <= first.at) return first.rgb
  for (let index = 1; index < stops.length; index += 1) {
    const before = stops[index - 1]
    const after = stops[index]
    if (before === undefined || after === undefined || at > after.at) continue
    const span = after.at - before.at
    const mix = span === 0 ? 1 : (at - before.at) / span
    return [
      Math.round(before.rgb[0] + (after.rgb[0] - before.rgb[0]) * mix),
      Math.round(before.rgb[1] + (after.rgb[1] - before.rgb[1]) * mix),
      Math.round(before.rgb[2] + (after.rgb[2] - before.rgb[2]) * mix),
    ]
  }
  return stops[stops.length - 1]?.rgb ?? first.rgb
}

/** A gradient's colour at the middle of each pixel of the part drawn, taken back to the layer's coordinates. */
function gradientPaint(
  stroke: GradientStroke,
  scale: PaintScale,
  area: Box,
): AreaPaint {
  const { width, height } = sizeOf(area)
  const stops = stroke.stops.map((stop) => ({
    rgb: colourBytes(stop.colour),
    at: stop.at,
  }))
  const colours = new Uint8Array(width * height * RGB)
  for (let row = 0; row < height; row += 1) {
    const y = (area.top + row + 0.5) / scale.y
    for (let column = 0; column < width; column += 1) {
      const x = (area.left + column + 0.5) / scale.x
      colours.set(
        gradientColour(stops, gradientShare(stroke, x, y)),
        (row * width + column) * RGB,
      )
    }
  }
  const full = new Float32Array(width * height).fill(1)
  return {
    coverage: toBytes(full, clipCoverage(stroke, scale, area)),
    colours,
  }
}

/** Adds the part of one run's rectangle, in the drawn pixels, that falls in each pixel of the part drawn. */
function addRectangle(
  shares: Float32Array,
  width: number,
  height: number,
  rectangle: Box,
): void {
  const top = Math.max(0, rectangle.top)
  const bottom = Math.min(height, rectangle.bottom)
  const left = Math.max(0, rectangle.left)
  const right = Math.min(width, rectangle.right)
  if (bottom <= top || right <= left) return
  for (let row = Math.floor(top); row < Math.ceil(bottom); row += 1) {
    const down = Math.min(bottom, row + 1) - Math.max(top, row)
    if (down <= 0) continue
    for (
      let column = Math.floor(left);
      column < Math.ceil(right);
      column += 1
    ) {
      const across = Math.min(right, column + 1) - Math.max(left, column)
      if (across <= 0) continue
      const index = row * width + column
      shares[index] = (shares[index] ?? 0) + across * down
    }
  }
}

/** A bucket's area over the part drawn: each pixel covered by how much of it the area's pixels cover. */
function bucketPaint(
  stroke: BucketStroke,
  scale: PaintScale,
  area: Box,
): AreaPaint {
  const { width, height } = sizeOf(area)
  const shares = new Float32Array(width * height)
  const { top, rows } = stroke.area
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] ?? []
    const y = top + index
    const rowTop = y * scale.y - area.top
    const rowBottom = (y + 1) * scale.y - area.top
    if (rowBottom <= 0 || rowTop >= height) continue
    for (let run = 0; run < row.length; run += 2) {
      addRectangle(shares, width, height, {
        left: (row[run] ?? 0) * scale.x - area.left,
        right: (row[run + 1] ?? 0) * scale.x - area.left,
        top: rowTop,
        bottom: rowBottom,
      })
    }
  }
  return {
    coverage: toBytes(shares, clipCoverage(stroke, scale, area)),
    colours: oneColour(stroke.colour, width * height),
  }
}

/** What an area stroke puts on each pixel of `area` at `scale`: the same numbers for the server and the engines. */
export function areaPaint(
  stroke: AreaStroke,
  scale: PaintScale,
  area: Box,
): AreaPaint {
  switch (stroke.tool) {
    case 'fill': {
      const coverage = fillCoverage(stroke, scale, area)
      return { coverage, colours: oneColour(stroke.colour, coverage.length) }
    }
    case 'gradient':
      return gradientPaint(stroke, scale, area)
    case 'bucket':
      return bucketPaint(stroke, scale, area)
  }
}

/**
 * An area stroke over `area` as the engines lay it, as `Dab` leaves a paint
 * stroke's dabs: RGBA rows, the colour premultiplied by the coverage, in
 * whole 8-bit levels, before the stroke's opacity.
 */
export function areaPixels(
  stroke: AreaStroke,
  scale: PaintScale,
  area: Box,
): Uint8Array<ArrayBuffer> {
  const { coverage, colours } = areaPaint(stroke, scale, area)
  const pixels = new Uint8Array(coverage.length * CHANNELS)
  for (let index = 0; index < coverage.length; index += 1) {
    const alpha = coverage[index] ?? 0
    if (alpha === 0) continue
    const at = index * RGB
    pixels.set(
      [
        Math.round(((colours[at] ?? 0) * alpha) / BYTE_MAX),
        Math.round(((colours[at + 1] ?? 0) * alpha) / BYTE_MAX),
        Math.round(((colours[at + 2] ?? 0) * alpha) / BYTE_MAX),
        alpha,
      ],
      index * CHANNELS,
    )
  }
  return pixels
}

/**
 * An area stroke over `area` as the server lays it with libvips: its colour
 * as it is where it covers, with the coverage times the opacity, each rounded
 * to a whole level as the engines' `Dab` and `LayStroke` round them.
 */
export function areaOverlay(
  stroke: AreaStroke,
  scale: PaintScale,
  area: Box,
): Uint8Array<ArrayBuffer> {
  const { coverage, colours } = areaPaint(stroke, scale, area)
  const opacity = Math.round((stroke.opacity / PERCENT) * BYTE_MAX)
  const pixels = new Uint8Array(coverage.length * CHANNELS)
  for (let index = 0; index < coverage.length; index += 1) {
    const alpha = Math.round(((coverage[index] ?? 0) * opacity) / BYTE_MAX)
    if (alpha === 0) continue
    const at = index * RGB
    pixels.set(
      [colours[at] ?? 0, colours[at + 1] ?? 0, colours[at + 2] ?? 0, alpha],
      index * CHANNELS,
    )
  }
  return pixels
}
