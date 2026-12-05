import { intersectBoxes } from '@/features/painting/stroke-geometry'
import type { Box } from '@/features/painting/stroke-geometry'
import { BYTE_MAX } from '@/lib/numbers'

import { ALPHA, BLUE, byte, GREEN, RED } from './dab-pixels.ts'
import type { PaintRaster } from './paint-raster.ts'
import { CHANNELS } from './raw-pixels.ts'

/** Pixels of a box of the painting in premultiplied colour, each channel from 0 to 255, so colours mix as light does and transparency carries no colour. */
export interface PremultipliedArea {
  box: Box
  width: number
  data: Float32Array
}

/** The box a raster covers, in the painting's pixels. */
export function rasterBox(raster: PaintRaster): Box {
  return {
    left: raster.left,
    top: raster.top,
    right: raster.left + raster.image.width,
    bottom: raster.top + raster.image.height,
  }
}

/** The raster's pixels over `box` in premultiplied colour, transparent where the box goes past the raster. */
export function premultipliedArea(
  raster: PaintRaster,
  box: Box,
): PremultipliedArea {
  const width = box.right - box.left
  const area = new Float32Array(width * (box.bottom - box.top) * CHANNELS)
  const read = intersectBoxes(box, rasterBox(raster))
  if (read === undefined) return { box, width, data: area }
  const { data, width: rasterWidth } = raster.image
  for (let y = read.top; y < read.bottom; y += 1) {
    for (let x = read.left; x < read.right; x += 1) {
      const from = ((y - raster.top) * rasterWidth + x - raster.left) * CHANNELS
      const to = ((y - box.top) * width + x - box.left) * CHANNELS
      const alpha = data[from + ALPHA] ?? 0
      const share = alpha / BYTE_MAX
      area[to + RED] = (data[from + RED] ?? 0) * share
      area[to + GREEN] = (data[from + GREEN] ?? 0) * share
      area[to + BLUE] = (data[from + BLUE] ?? 0) * share
      area[to + ALPHA] = alpha
    }
  }
  return { box, width, data: area }
}

/** The raster's premultiplied colour at pixel (x, y) of the painting, transparent off the raster. */
export function premultipliedAt(
  raster: PaintRaster,
  x: number,
  y: number,
): [number, number, number, number] {
  const { width, height, data } = raster.image
  const column = x - raster.left
  const row = y - raster.top
  if (column < 0 || row < 0 || column >= width || row >= height)
    return [0, 0, 0, 0]
  return readPremultiplied(data, (row * width + column) * CHANNELS)
}

/** Writes a premultiplied colour into 8-bit straight pixels at `at`, rounding it as a layer is kept. */
export function writePremultiplied(
  data: Uint8Array,
  at: number,
  [red, green, blue, alpha]: readonly [number, number, number, number],
): void {
  if (alpha < 0.5) {
    data.fill(0, at, at + CHANNELS)
    return
  }
  const unshare = BYTE_MAX / Math.min(alpha, BYTE_MAX)
  data[at + RED] = byte(red * unshare)
  data[at + GREEN] = byte(green * unshare)
  data[at + BLUE] = byte(blue * unshare)
  data[at + ALPHA] = byte(alpha)
}

/** The premultiplied colour of an 8-bit straight pixel at `at`. */
export function readPremultiplied(
  data: Uint8Array,
  at: number,
): [number, number, number, number] {
  const alpha = data[at + ALPHA] ?? 0
  const share = alpha / BYTE_MAX
  return [
    (data[at + RED] ?? 0) * share,
    (data[at + GREEN] ?? 0) * share,
    (data[at + BLUE] ?? 0) * share,
    alpha,
  ]
}
