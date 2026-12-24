import type { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'

import sharp from 'sharp'

import { PYRAMID_CHANNELS } from '@/lib/images/tile-pyramid'

import type { RawImage } from './raw-pixels.ts'

/** A picture made small enough to be looked at whole, with the size of the picture itself. */
export type SmallPicture = {
  data: Buffer
  mediaType: 'image/webp'
  /** The size of the picture before it was made small. */
  width: number
  height: number
}

/** The longest side a small picture has: enough to judge it by, and no more than an AI model reads anyway. */
export const SMALL_PICTURE_SIDE = 1024
const QUALITY = 80
const MEDIA_TYPE = 'image/webp'

/** A small picture from pixels that are small already. */
export async function smallPictureOf(
  pixels: RawImage,
  size: { width: number; height: number },
): Promise<SmallPicture> {
  const { data, width, height } = pixels
  const encoded = await sharp(data, {
    raw: { width, height, channels: PYRAMID_CHANNELS },
  })
    .webp({ quality: QUALITY })
    .toBuffer()
  return { data: encoded, mediaType: MEDIA_TYPE, ...size }
}

/** A small picture from a stored render, which is no bigger than a screen. */
export async function shrunkRender(
  render: Readable,
  { width, height }: { width: number; height: number },
): Promise<SmallPicture> {
  const data = await sharp(await buffer(render))
    .resize({
      width: SMALL_PICTURE_SIDE,
      height: SMALL_PICTURE_SIDE,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: QUALITY })
    .toBuffer()
  return { data, mediaType: MEDIA_TYPE, width, height }
}
