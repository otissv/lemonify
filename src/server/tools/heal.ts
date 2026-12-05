import type { HealStroke } from '@/features/painting/stroke'
import { BYTE_MAX } from '@/lib/numbers'

import {
  HEAL_MARGIN,
  healSolveStep,
  shiftedBox,
  sourceOffset,
  widenedBox,
} from '@/features/painting/sampled-strokes'
import { intersectBoxes, strokeBox } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'

import { boxOnRaster, cloneLive, mixed } from './clone.ts'
import type { CloneCoverage } from './clone.ts'
import { ALPHA } from './dab-pixels.ts'
import { solveMembrane } from './heal-solve.ts'
import type { PaintRaster } from './paint-raster.ts'
import {
  premultipliedAt,
  rasterBox,
  readPremultiplied,
  writePremultiplied,
} from './premultiplied-area.ts'
import { CHANNELS } from './raw-pixels.ts'
import { strokeCoverage } from './stroke-coverage.ts'

type Colour = [number, number, number, number]

/** What a heal copies from: the layer as it was, or a live clone of it at full hardness, flow and opacity, and how much that clone covered. */
interface HealSource {
  picture: PaintRaster
  cloned: CloneCoverage | undefined
  offset: readonly [number, number]
}

/** A copy of the raster's pixels, so a live clone worked out on it leaves the raster as it was. */
function copied(raster: PaintRaster): PaintRaster {
  return {
    ...raster,
    image: { ...raster.image, data: Buffer.from(raster.image.data) },
  }
}

/** The raster's pixels over `box` on a raster of their own, transparent past its edge: what a heal copies from as it was, kept apart from the pixels the heal changes. */
function snapshot(raster: PaintRaster, box: Box): PaintRaster {
  const width = box.right - box.left
  const height = box.bottom - box.top
  const data = Buffer.alloc(width * height * CHANNELS)
  const read = intersectBoxes(box, rasterBox(raster))
  if (read !== undefined) {
    const rowBytes = (read.right - read.left) * CHANNELS
    for (let y = read.top; y < read.bottom; y += 1) {
      const from =
        ((y - raster.top) * raster.image.width + read.left - raster.left) *
        CHANNELS
      const to = ((y - box.top) * width + read.left - box.left) * CHANNELS
      raster.image.data.copy(data, to, from, from + rowBytes)
    }
  }
  return { image: { data, width, height }, left: box.left, top: box.top }
}

function healSource(
  raster: PaintRaster,
  stroke: HealStroke,
  area: Box,
  scale: PaintScale,
): HealSource {
  const offset = sourceOffset(stroke, scale)
  const box = boxOnRaster(stroke, raster, scale)
  if (stroke.sampling === 'before' || box === undefined) {
    return {
      picture: snapshot(raster, shiftedBox(area, offset)),
      cloned: undefined,
      offset,
    }
  }
  const picture = copied(raster)
  const full = { ...stroke.brush, hardness: 100, flow: 100, opacity: 100 }
  const cloned = cloneLive(
    picture,
    { ...stroke, brush: full },
    offset,
    box,
    scale,
  )
  return { picture, cloned, offset }
}

/** What is copied next to the stroke at (x, y): the source moved by the offset, where the layer is compared with it. */
function outsideAt(
  { picture, offset }: HealSource,
  x: number,
  y: number,
): Colour {
  return premultipliedAt(picture, x + offset[0], y + offset[1])
}

/** What is copied under the brush at (x, y): the live clone where it covered, else the source moved by the offset. */
function insideAt(source: HealSource, x: number, y: number): Colour {
  const { cloned } = source
  if (cloned !== undefined) {
    const { box, covered } = cloned
    const within =
      x >= box.left && x < box.right && y >= box.top && y < box.bottom
    const width = box.right - box.left
    if (within && (covered[(y - box.top) * width + x - box.left] ?? 0) > 0) {
      return premultipliedAt(source.picture, x, y)
    }
  }
  return outsideAt(source, x, y)
}

/** The solve's grid over the area: every `step`-th pixel each way. */
interface SolveGrid {
  step: number
  width: number
  height: number
}

/**
 * The known differences between the layer and its source, where the brush
 * does not cover, on the solve's grid: each grid pixel the average of the
 * known ones in its block, known by the share of its block that is.
 */
function seeded(
  raster: PaintRaster,
  area: Box,
  coverage: Uint8Array,
  source: HealSource,
  grid: SolveGrid,
): { values: Float32Array; known: Float32Array } {
  const values = new Float32Array(grid.width * grid.height * CHANNELS)
  const known = new Float32Array(grid.width * grid.height)
  const width = area.right - area.left
  const { data, width: rasterWidth } = raster.image
  for (let y = area.top; y < area.bottom; y += 1) {
    const row = Math.floor((y - area.top) / grid.step) * grid.width
    for (let x = area.left; x < area.right; x += 1) {
      if ((coverage[(y - area.top) * width + x - area.left] ?? 0) > 0) continue
      const cell = row + Math.floor((x - area.left) / grid.step)
      const layer = readPremultiplied(
        data,
        ((y - raster.top) * rasterWidth + x - raster.left) * CHANNELS,
      )
      const from = outsideAt(source, x, y)
      known[cell] = (known[cell] ?? 0) + 1
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const at = cell * CHANNELS + channel
        values[at] =
          (values[at] ?? 0) + (layer[channel] ?? 0) - (from[channel] ?? 0)
      }
    }
  }
  const block = grid.step * grid.step
  for (let cell = 0; cell < known.length; cell += 1) {
    const count = known[cell] ?? 0
    if (count > 0) {
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const at = cell * CHANNELS + channel
        values[at] = (values[at] ?? 0) / count
      }
    }
    known[cell] = count / block
  }
  return { values, known }
}

/** The solve's answer at a pixel of the area, read bilinearly from its grid, the grid's edge repeated past it. */
function answerAt(
  answer: Float32Array,
  grid: SolveGrid,
  dx: number,
  dy: number,
): Colour {
  const gx = Math.min(grid.width - 1, Math.max(0, (dx + 0.5) / grid.step - 0.5))
  const gy = Math.min(
    grid.height - 1,
    Math.max(0, (dy + 0.5) / grid.step - 0.5),
  )
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const x1 = Math.min(grid.width - 1, x0 + 1)
  const y1 = Math.min(grid.height - 1, y0 + 1)
  const fx = gx - x0
  const fy = gy - y0
  const result: Colour = [0, 0, 0, 0]
  for (let channel = 0; channel < CHANNELS; channel += 1) {
    const at = (x: number, y: number): number =>
      answer[(y * grid.width + x) * CHANNELS + channel] ?? 0
    const top = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * fx
    const bottom = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * fx
    result[channel] = top + (bottom - top) * fy
  }
  return result
}

/**
 * Heals the raster in place (section 4 of the painting to-do): copies like a
 * clone, then blends the copy into the pixels round it with no seam
 * (decision 32). Where the brush does not cover, the difference between the
 * layer and its source is known; under the brush it is filled smoothly from
 * the edge by `solveMembrane`, over the stroke's box with a margin, on a
 * grid no larger than `MAX_HEAL_SOLVE_PIXELS`, and added to the copy, so the
 * copy keeps its texture and takes the colour and light round it. The result
 * is laid by how much the brush covers, as paint is. Only the layer's own
 * pixels are read, and nothing outside the clip changes. The raster must
 * belong to the caller.
 */
export async function heal(
  raster: PaintRaster,
  stroke: HealStroke,
  scale: PaintScale,
): Promise<void> {
  const box = strokeBox(stroke, scale)
  if (box === undefined) return
  const area = intersectBoxes(widenedBox(box, HEAL_MARGIN), rasterBox(raster))
  if (area === undefined) return
  const coverage = await strokeCoverage(stroke, area, scale)
  const source = healSource(raster, stroke, area, scale)
  const width = area.right - area.left
  const height = area.bottom - area.top
  const step = healSolveStep(width, height)
  const grid = {
    step,
    width: Math.ceil(width / step),
    height: Math.ceil(height / step),
  }
  const { values, known } = seeded(raster, area, coverage, source, grid)
  const answer = solveMembrane(values, known, grid.width, grid.height)
  const { data, width: rasterWidth } = raster.image
  for (let y = area.top; y < area.bottom; y += 1) {
    for (let x = area.left; x < area.right; x += 1) {
      const covered = coverage[(y - area.top) * width + x - area.left] ?? 0
      if (covered === 0) continue
      const copy = insideAt(source, x, y)
      const filled = answerAt(answer, grid, x - area.left, y - area.top)
      const alpha = Math.min(
        BYTE_MAX,
        Math.max(0, (copy[ALPHA] ?? 0) + (filled[ALPHA] ?? 0)),
      )
      const healed: Colour = [0, 0, 0, alpha]
      for (let channel = 0; channel < ALPHA; channel += 1) {
        healed[channel] = Math.min(
          alpha,
          Math.max(0, (copy[channel] ?? 0) + (filled[channel] ?? 0)),
        )
      }
      const at = ((y - raster.top) * rasterWidth + x - raster.left) * CHANNELS
      writePremultiplied(
        data,
        at,
        mixed(readPremultiplied(data, at), healed, covered / BYTE_MAX),
      )
    }
  }
}
