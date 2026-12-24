import { open } from 'node:fs/promises'
import type { FileHandle } from 'node:fs/promises'

import sharp from 'sharp'

import {
  PYRAMID_CHANNELS,
  pyramidBytes,
  pyramidLevels,
  tileRegion,
} from '@/lib/images/tile-pyramid'

import type { RawImage } from './raw-pixels.ts'

/**
 * Tiles are lossless WebP with every pixel exact, as every picture made for
 * the screen is (decision 23 of the browser preview to-do), encoded with the
 * least effort: one is made each time the browser asks for it, so speed
 * matters more than a few bytes.
 */
const TILE_WEBP = { lossless: true, exact: true, effort: 0 } as const

/** A pyramid file that is not the size its picture needs, so it was cut short or belongs to another picture. */
export class DamagedPyramidError extends Error {
  override name = 'DamagedPyramidError'
}

/**
 * Writes a picture as a tile pyramid (decision 27 of the browser preview
 * to-do): every level of `pyramidLevels`, one after another, as raw RGBA
 * rows, so any tile of any level is read straight from the file without
 * decoding the rest. Each level is the one before it shrunk by Sharp. Gives
 * the size of the picture.
 */
export async function writePyramid(
  picture: RawImage,
  file: string,
): Promise<{ width: number; height: number }> {
  if (
    picture.data.length !==
    picture.width * picture.height * PYRAMID_CHANNELS
  ) {
    throw new RangeError('A pyramid is written from RGBA pixels.')
  }
  const levels = pyramidLevels(picture)
  const handle = await open(file, 'w')
  try {
    let previous = picture
    await handle.write(previous.data)
    for (const level of levels.slice(1)) {
      const data = await sharp(previous.data, {
        raw: {
          width: previous.width,
          height: previous.height,
          channels: PYRAMID_CHANNELS,
        },
      })
        .resize(level.width, level.height, { fit: 'fill' })
        .raw()
        .toBuffer()
      previous = { data, width: level.width, height: level.height }
      await handle.write(data)
    }
  } finally {
    await handle.close()
  }
  return { width: picture.width, height: picture.height }
}

/** Fails when a pyramid file is not as long as its picture needs. */
async function requireWhole(
  handle: FileHandle,
  size: { width: number; height: number },
): Promise<void> {
  const { size: bytes } = await handle.stat()
  if (bytes === pyramidBytes(size)) return
  throw new DamagedPyramidError(
    `The pyramid file has ${bytes} bytes; its picture needs ${pyramidBytes(size)}.`,
  )
}

/** The largest level of a pyramid file with no side longer than `maxSide`, whole, as raw RGBA pixels. */
export async function readOverview(
  file: string,
  size: { width: number; height: number },
  maxSide: number,
): Promise<RawImage> {
  const level = pyramidLevels(size).find(
    ({ width, height }) => width <= maxSide && height <= maxSide,
  )
  if (level === undefined) {
    throw new RangeError(`The picture has no level as small as ${maxSide}.`)
  }
  const { width, height, offset } = level
  const handle = await open(file, 'r')
  try {
    await requireWhole(handle, size)
    const data = Buffer.alloc(width * height * PYRAMID_CHANNELS)
    await handle.read(data, 0, data.length, offset)
    return { data, width, height }
  } finally {
    await handle.close()
  }
}

/** One tile of a level of a pyramid file, as raw RGBA pixels. */
export async function readTile(
  file: string,
  size: { width: number; height: number },
  level: number,
  column: number,
  row: number,
): Promise<RawImage> {
  const found = pyramidLevels(size)[level]
  if (found === undefined || !Number.isInteger(level)) {
    throw new RangeError(`The picture has no level ${level}.`)
  }
  const region = tileRegion(found, column, row)
  const handle = await open(file, 'r')
  try {
    await requireWhole(handle, size)
    const rowBytes = region.width * PYRAMID_CHANNELS
    const data = Buffer.alloc(rowBytes * region.height)
    for (let line = 0; line < region.height; line += 1) {
      const position =
        found.offset +
        ((region.top + line) * found.width + region.left) * PYRAMID_CHANNELS
      await handle.read(data, line * rowBytes, rowBytes, position)
    }
    return { data, width: region.width, height: region.height }
  } finally {
    await handle.close()
  }
}

/** A tile as the browser is sent it. */
export function encodeTile(tile: RawImage): Promise<Buffer> {
  return sharp(tile.data, {
    raw: { width: tile.width, height: tile.height, channels: PYRAMID_CHANNELS },
  })
    .webp(TILE_WEBP)
    .toBuffer()
}
