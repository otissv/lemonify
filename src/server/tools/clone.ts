import type { Brush, CloneStroke, Stroke } from '@/features/painting/stroke'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

import { shiftedBox, sourceOffset } from '@/features/painting/sampled-strokes'
import type { SampledStroke } from '@/features/painting/sampled-strokes'
import { intersectBoxes, strokeBox } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { workedDabs } from '@/features/painting/worked-dabs'

import { falloff, inside, isConvex } from './dab-pixels.ts'
import type { Corner } from './dab-pixels.ts'
import type { PaintRaster } from './paint-raster.ts'
import {
  premultipliedArea,
  rasterBox,
  readPremultiplied,
  writePremultiplied,
} from './premultiplied-area.ts'
import type { PremultipliedArea } from './premultiplied-area.ts'
import { CHANNELS } from './raw-pixels.ts'
import { strokeCoverage } from './stroke-coverage.ts'

/** Below this, what is left for a dab to cover is nothing, and the dab changes nothing. */
const NOTHING_LEFT = 1e-6

/** The premultiplied colour at pixel (x, y) of an area. */
export function areaColour(
  area: PremultipliedArea,
  x: number,
  y: number,
): [number, number, number, number] {
  const at = ((y - area.box.top) * area.width + x - area.box.left) * CHANNELS
  const { data } = area
  return [
    data[at] ?? 0,
    data[at + 1] ?? 0,
    data[at + 2] ?? 0,
    data[at + 3] ?? 0,
  ]
}

/** `from` moved toward `to` by `share`, channel by channel. */
export function mixed(
  from: readonly [number, number, number, number],
  to: readonly [number, number, number, number],
  share: number,
): [number, number, number, number] {
  return [
    from[0] + (to[0] - from[0]) * share,
    from[1] + (to[1] - from[1]) * share,
    from[2] + (to[2] - from[2]) * share,
    from[3] + (to[3] - from[3]) * share,
  ]
}

/** The stroke's box on the raster, or undefined when it misses it. */
export function boxOnRaster(
  stroke: SampledStroke,
  raster: PaintRaster,
  scale: PaintScale,
): Box | undefined {
  const box = strokeBox(stroke, scale)
  return box === undefined ? undefined : intersectBoxes(box, rasterBox(raster))
}

/** Clones from the layer as it was before the stroke: every pixel moves toward its source by how much the stroke covers it, as paint would lay its colour. */
async function cloneBefore(
  raster: PaintRaster,
  stroke: SampledStroke,
  scale: PaintScale,
): Promise<void> {
  const box = boxOnRaster(stroke, raster, scale)
  if (box === undefined) return
  const coverage = await strokeCoverage(stroke, box, scale)
  const offset = sourceOffset(stroke, scale)
  const source = premultipliedArea(raster, shiftedBox(box, offset))
  const { data, width } = raster.image
  const boxWidth = box.right - box.left
  for (let y = box.top; y < box.bottom; y += 1) {
    for (let x = box.left; x < box.right; x += 1) {
      const covered = coverage[(y - box.top) * boxWidth + x - box.left] ?? 0
      if (covered === 0) continue
      const at = ((y - raster.top) * width + x - raster.left) * CHANNELS
      const from = areaColour(source, x + offset[0], y + offset[1])
      const result = mixed(
        readPremultiplied(data, at),
        from,
        covered / BYTE_MAX,
      )
      writePremultiplied(data, at, result)
    }
  }
}

/** What a live clone works out from: the brush, the path and the clip of the stroke. */
export interface LiveCloned {
  brush: Brush
  points: SampledStroke['points']
  clip: Stroke['clip']
}

/** How much a live clone has covered each pixel of its box, in whole levels from 0 to 255, as the engines keep it in an 8-bit texture. */
export interface CloneCoverage {
  box: Box
  covered: Uint8Array
}

/**
 * Clones dab by dab from the layer as the stroke paints it (decision 31),
 * in place: each dab copies its source as it is just before that dab, so a
 * dab can copy what an earlier one put down. Coverage builds up as dabs
 * overlap, as it does for paint, and the stroke never covers more than its
 * opacity. Pixels and coverage are rounded to bytes after every dab, as the
 * engines keep them. Gives how much each pixel was covered.
 */
export function cloneLive(
  raster: PaintRaster,
  stroke: LiveCloned,
  offset: readonly [number, number],
  box: Box,
  scale: PaintScale,
): CloneCoverage {
  const boxWidth = box.right - box.left
  const covered = new Uint8Array(boxWidth * (box.bottom - box.top))
  const hard = stroke.brush.hardness / PERCENT
  const flow = stroke.brush.flow / PERCENT
  const opacity = stroke.brush.opacity / PERCENT
  const clip = stroke.clip.map(([x, y]): Corner => [x * scale.x, y * scale.y])
  const convex = isConvex(clip)
  const { data, width } = raster.image
  for (const [x, y, radius] of workedDabs(stroke, scale)) {
    const cx = x * scale.x
    const cy = y * scale.y
    const rx = radius * scale.x
    const ry = radius * scale.y
    if (rx <= 0 || ry <= 0) continue
    const reach = intersectBoxes(box, {
      left: Math.floor(cx - rx),
      top: Math.floor(cy - ry),
      right: Math.ceil(cx + rx),
      bottom: Math.ceil(cy + ry),
    })
    if (reach === undefined) continue
    const source = premultipliedArea(raster, shiftedBox(reach, offset))
    const wholly =
      convex &&
      inside(reach.left + 0.5, reach.top + 0.5, clip) &&
      inside(reach.right - 0.5, reach.top + 0.5, clip) &&
      inside(reach.left + 0.5, reach.bottom - 0.5, clip) &&
      inside(reach.right - 0.5, reach.bottom - 0.5, clip)
    for (let py = reach.top; py < reach.bottom; py += 1) {
      const across = (py + 0.5 - cy) / ry
      for (let px = reach.left; px < reach.right; px += 1) {
        const along = (px + 0.5 - cx) / rx
        const cover = falloff(along * along + across * across, hard) * flow
        if (cover <= 0) continue
        if (!wholly && !inside(px + 0.5, py + 0.5, clip)) continue
        const index = (py - box.top) * boxWidth + px - box.left
        const level = covered[index] ?? 0
        const before = level / BYTE_MAX
        const after = Math.round((before + cover * (1 - before)) * BYTE_MAX)
        if (after === level) continue
        covered[index] = after
        const left = 1 - opacity * before
        if (left <= NOTHING_LEFT) continue
        const share = (opacity * (after / BYTE_MAX - before)) / left
        const at = ((py - raster.top) * width + px - raster.left) * CHANNELS
        const from = areaColour(source, px + offset[0], py + offset[1])
        writePremultiplied(
          data,
          at,
          mixed(readPremultiplied(data, at), from, share),
        )
      }
    }
  }
  return { box, covered }
}

/**
 * Clones the raster in place (section 4 of the painting to-do): copies the
 * layer's own pixels from the source, at the stroke's offset, under its
 * brush (decisions 29 to 31). A source past the raster's edge is
 * transparent, since only the layer's own pixels are read. Nothing outside
 * the stroke's clip changes. The raster must belong to the caller.
 */
export async function clone(
  raster: PaintRaster,
  stroke: CloneStroke,
  scale: PaintScale,
): Promise<void> {
  if (stroke.sampling === 'before') {
    await cloneBefore(raster, stroke, scale)
    return
  }
  const box = boxOnRaster(stroke, raster, scale)
  if (box === undefined) return
  cloneLive(raster, stroke, sourceOffset(stroke, scale), box, scale)
}
