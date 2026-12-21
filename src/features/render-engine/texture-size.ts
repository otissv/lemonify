import { BYTES_PER_PIXEL } from '@/features/render-engine/render-engine-limits'
import {
  RenderPlanError,
  TextureSizeError,
} from '@/features/render-engine/render-engine-errors'
import type { Pixels, TextureSize } from '@/features/render-engine/renderer'

/** Refuses a size with no pixels, or with a side longer than the GPU holds. */
export function checkTextureSize(
  size: TextureSize,
  maxTextureSize: number,
): void {
  const { width, height } = size
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    throw new TextureSizeError(
      `A picture of ${width} × ${height} has no pixels to draw.`,
    )
  }
  if (width > maxTextureSize || height > maxTextureSize) {
    throw new TextureSizeError(
      `A picture of ${width} × ${height} is bigger than this GPU holds (${maxTextureSize} px a side).`,
    )
  }
}

/** Refuses pixel data whose length does not match its size. */
export function checkPixels(pixels: Pixels): void {
  const expected = pixels.width * pixels.height * BYTES_PER_PIXEL
  if (pixels.data.length === expected) return
  throw new RenderPlanError(
    `A ${pixels.width} × ${pixels.height} picture needs ${expected} bytes, not ${pixels.data.length}.`,
  )
}
