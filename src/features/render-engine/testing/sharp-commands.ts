import sharp from 'sharp'
import type { Sharp } from 'sharp'
import type { BrowserCommand } from 'vitest/node'

import { makeImages } from '../../../../e2e/fixtures.ts'
import type {
  SharpFill,
  SharpPicture,
  SharpPixels,
  SharpReference,
} from './sharp-picture.ts'

const ALPHA_MAX = 255

async function rawOf(image: Sharp): Promise<SharpPixels> {
  const { data, info } = await image
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return {
    width: info.width,
    height: info.height,
    raw: data.toString('base64'),
  }
}

/** Sharp's own pixels of a test picture, and the lossless WebP the browser decodes, run in Node for the browser tests. */
export const sharpPicture: BrowserCommand<[name: SharpPicture]> = async (
  _context,
  name,
): Promise<SharpReference> => {
  const images = await makeImages()
  const source = images[name]
  const pixels = await rawOf(sharp(source))
  const webp = await sharp(source).webp({ lossless: true }).toBuffer()
  return { ...pixels, webp: webp.toString('base64') }
}

/** A canvas Sharp creates filled with one colour. */
export const sharpFill: BrowserCommand<[fill: SharpFill]> = async (
  _context,
  fill,
): Promise<SharpPixels> => {
  const [r, g, b, alpha] = fill.rgba
  return rawOf(
    sharp({
      create: {
        width: fill.width,
        height: fill.height,
        channels: 4,
        background: { r, g, b, alpha: alpha / ALPHA_MAX },
      },
    }),
  )
}
