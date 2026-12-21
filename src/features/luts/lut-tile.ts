import type { Lut } from '@/features/luts/lut'
import { LutInput, applyLut } from '@/features/luts/lut-lookup'

/** The side of the square picture each LUT is shown on: twice a library tile's width, for dense screens. */
export const LUT_TILE_SIZE = 256

export interface SquareCrop {
  x: number
  y: number
  side: number
}

/** The largest square in the middle of a picture. */
export function squareCrop(width: number, height: number): SquareCrop {
  const side = Math.min(width, height)
  return {
    x: Math.floor((width - side) / 2),
    y: Math.floor((height - side) / 2),
    side,
  }
}

/** A copy of 8-bit sRGB RGBA pixels shown through the LUT, as the stored LUT is applied everywhere else; alpha is kept. */
export function lutTilePixels(
  sample: Uint8ClampedArray,
  lut: Lut,
): Uint8ClampedArray<ArrayBuffer> {
  const looked = applyLut(
    new Uint8Array(sample.buffer, sample.byteOffset, sample.length),
    lut,
    LutInput.Srgb,
  )
  return new Uint8ClampedArray(looked)
}
