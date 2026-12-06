import type { MaskImage } from '@/features/masks/mask'
import type { Grid } from '@/features/painting/coverage-grid'
import type { PaintScale } from '@/features/painting/stroke-geometry'
import { layerPlacement, layerSize } from '@/features/pipeline/layer-geometry'
import type { Size } from '@/features/pipeline/layer-geometry'
import { BYTE_MAX } from '@/lib/numbers'

export const CHANNELS = 4
export const ALPHA = 3
/** Rec. 601 weights, as Photoshop turns colour to grey. */
const LUMA = [0.299, 0.587, 0.114] as const
const DEGREES = 180

/** A decoded library image: RGBA bytes, alpha not multiplied in. */
export interface MaskPixels {
  width: number
  height: number
  data: Uint8Array
}

/** The grey of the RGBA pixel starting at `at`, from 0 to 1. */
export function greyAt(data: Uint8Array, at: number): number {
  return (
    (LUMA[0] * (data[at] ?? 0) +
      LUMA[1] * (data[at + 1] ?? 0) +
      LUMA[2] * (data[at + 2] ?? 0)) /
    BYTE_MAX
  )
}

/** Each pixel's share, brightness times alpha (transparent counts as black) or alpha alone. */
function sharesOf(
  pixels: MaskPixels,
  channel: MaskImage['channel'],
): Float32Array {
  const shares = new Float32Array(pixels.width * pixels.height)
  for (let index = 0; index < shares.length; index += 1) {
    const at = index * CHANNELS
    const alpha = (pixels.data[at + ALPHA] ?? 0) / BYTE_MAX
    if (channel === 'alpha') {
      shares[index] = alpha
      continue
    }
    shares[index] = greyAt(pixels.data, at) * alpha
  }
  return shares
}

/** Bilinear between pixel centres, the edge pixels held out to the image's edge. */
function sampled(
  shares: Float32Array,
  pixels: MaskPixels,
  u: number,
  v: number,
): number {
  const x = Math.min(Math.max(u - 0.5, 0), pixels.width - 1)
  const y = Math.min(Math.max(v - 0.5, 0), pixels.height - 1)
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = Math.min(x0 + 1, pixels.width - 1)
  const y1 = Math.min(y0 + 1, pixels.height - 1)
  const fx = x - x0
  const fy = y - y0
  const row0 = y0 * pixels.width
  const row1 = y1 * pixels.width
  const top =
    (shares[row0 + x0] ?? 0) * (1 - fx) + (shares[row0 + x1] ?? 0) * fx
  const bottom =
    (shares[row1 + x0] ?? 0) * (1 - fx) + (shares[row1 + x1] ?? 0) * fx
  return top * (1 - fy) + bottom * fy
}

/**
 * How much an image part shows at each grid pixel (decision 12): sized by
 * its fit and scale against `space` (the canvas, or the layer for a layer
 * mask), turned about its centre, its turned bounds put against the anchor
 * and moved by across and down, exactly as a layer is placed. Nothing shows
 * beyond the image.
 */
export function imageShares(
  image: MaskImage,
  pixels: MaskPixels,
  space: Size,
  scale: PaintScale,
  grid: Grid,
): Float32Array {
  const size = layerSize(space, pixels, image.fit, image.scale)
  const angle = (image.rotation * Math.PI) / DEGREES
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const bounds = {
    width: Math.max(
      1,
      Math.round(Math.abs(size.width * cos) + Math.abs(size.height * sin)),
    ),
    height: Math.max(
      1,
      Math.round(Math.abs(size.width * sin) + Math.abs(size.height * cos)),
    ),
  }
  const at = layerPlacement(space, bounds, image.anchor, image.x, image.y)
  const centreX = at.left + bounds.width / 2
  const centreY = at.top + bounds.height / 2
  const across = pixels.width / size.width
  const down = pixels.height / size.height
  const sourceShares = sharesOf(pixels, image.channel)
  const shares = new Float32Array(grid.width * grid.height)
  for (let row = 0; row < grid.height; row += 1) {
    const dy = (grid.box.top + row + 0.5) / scale.y - centreY
    for (let column = 0; column < grid.width; column += 1) {
      const dx = (grid.box.left + column + 0.5) / scale.x - centreX
      const x = cos * dx + sin * dy + size.width / 2
      const y = -sin * dx + cos * dy + size.height / 2
      if (x < 0 || y < 0 || x >= size.width || y >= size.height) continue
      shares[row * grid.width + column] = sampled(
        sourceShares,
        pixels,
        x * across,
        y * down,
      )
    }
  }
  return shares
}
