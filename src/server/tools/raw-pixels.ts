import sharp from 'sharp'
import type { Sharp } from 'sharp'

import type { LayerBlend } from '@/features/pipeline/layer'
import { PERCENT } from '@/lib/numbers'

export const CHANNELS = 4
const ALPHA = 3
export const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 }

/** 8-bit RGBA pixels, rows from the top, alpha not premultiplied. */
export interface RawImage {
  data: Buffer
  width: number
  height: number
}

/** An image file as pixels, turned the way its camera says. */
export async function decode(file: string): Promise<RawImage> {
  const { data, info } = await sharp(file)
    .autoOrient()
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

/** Sharp reading the pixels. */
export function fromRaw(image: RawImage): Sharp {
  return sharp(image.data, {
    raw: { width: image.width, height: image.height, channels: CHANNELS },
  })
}

export async function toRaw(pipeline: Sharp): Promise<RawImage> {
  const { data, info } = await pipeline
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

export function crop(
  image: RawImage,
  region: { left: number; top: number; width: number; height: number },
): Promise<RawImage> {
  return toRaw(fromRaw(image).extract(region))
}

/** Multiplies every pixel's alpha by `opacity` (a percentage); the colours are untouched. */
export function fade(image: RawImage, opacity: number): void {
  if (opacity >= PERCENT) return
  const factor = opacity / PERCENT
  for (let at = ALPHA; at < image.data.length; at += CHANNELS) {
    image.data[at] = Math.round((image.data[at] ?? 0) * factor)
  }
}

export function composeOnto(
  canvas: RawImage,
  part: RawImage,
  at: { left: number; top: number },
  blend: LayerBlend,
): Promise<RawImage> {
  return toRaw(
    fromRaw(canvas).composite([
      {
        input: part.data,
        raw: { width: part.width, height: part.height, channels: CHANNELS },
        left: at.left,
        top: at.top,
        blend: blend === 'normal' ? 'over' : blend,
      },
    ]),
  )
}
