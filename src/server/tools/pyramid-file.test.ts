import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { pyramidBytes, pyramidLevels } from '@/lib/images/tile-pyramid'

import {
  DamagedPyramidError,
  encodeTile,
  readTile,
  writePyramid,
} from './pyramid-file.ts'
import type { RawImage } from './raw-pixels.ts'

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-pyramid-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

/** Every pixel different, alpha too, so a pixel read from the wrong place shows. */
function noise(width: number, height: number): RawImage {
  const data = Buffer.alloc(width * height * 4)
  for (let index = 0; index < data.length; index += 1) {
    data[index] = (index * 97 + (index >> 4) * 31) % 256
  }
  return { data, width, height }
}

function region(
  image: RawImage,
  left: number,
  top: number,
  width: number,
  height: number,
): Buffer {
  const out = Buffer.alloc(width * height * 4)
  for (let row = 0; row < height; row += 1) {
    const from = ((top + row) * image.width + left) * 4
    image.data.copy(out, row * width * 4, from, from + width * 4)
  }
  return out
}

describe('a picture kept as a tile pyramid on disk (decision 27 of the browser preview to-do)', () => {
  it('keeps every level, the picture itself first, in the bytes the shared geometry counts', async () => {
    const picture = noise(1301, 777)
    const file = path.join(directory, 'picture.pyramid')

    expect(await writePyramid(picture, file)).toEqual({
      width: 1301,
      height: 777,
    })

    expect((await stat(file)).size).toBe(pyramidBytes(picture))
  })

  it('reads a tile of the picture itself exactly, the last ones cut to the edge', async () => {
    const picture = noise(1301, 777)
    const file = path.join(directory, 'picture.pyramid')
    await writePyramid(picture, file)

    const corner = await readTile(file, picture, 0, 2, 1)

    expect([corner.width, corner.height]).toEqual([277, 265])
    expect(corner.data.equals(region(picture, 1024, 512, 277, 265))).toBe(true)
  })

  it('keeps each smaller level as Sharp shrinks the one before it', async () => {
    const picture = noise(1301, 777)
    const file = path.join(directory, 'picture.pyramid')
    await writePyramid(picture, file)
    const [, half] = pyramidLevels(picture)
    if (half === undefined) throw new Error('No second level.')
    const expected = await sharp(picture.data, {
      raw: { width: 1301, height: 777, channels: 4 },
    })
      .resize(half.width, half.height, { fit: 'fill' })
      .raw()
      .toBuffer()

    const tile = await readTile(file, picture, 1, 1, 0)

    expect([tile.width, tile.height]).toEqual([139, 389])
    expect(
      tile.data.equals(
        region(
          { data: expected, width: half.width, height: half.height },
          512,
          0,
          139,
          389,
        ),
      ),
    ).toBe(true)
  })

  it('refuses a tile the picture does not have', async () => {
    const picture = noise(40, 30)
    const file = path.join(directory, 'picture.pyramid')
    await writePyramid(picture, file)

    await expect(readTile(file, picture, 1, 0, 0)).rejects.toThrow(RangeError)
    await expect(readTile(file, picture, 0, 1, 0)).rejects.toThrow(RangeError)
  })

  it('refuses a file that is not the size its picture needs', async () => {
    const file = path.join(directory, 'picture.pyramid')
    await writeFile(file, Buffer.alloc(10))

    await expect(
      readTile(file, { width: 40, height: 30 }, 0, 0, 0),
    ).rejects.toThrow(DamagedPyramidError)
  })

  it('encodes a tile as a lossless WebP with every pixel exact, transparent ones too', async () => {
    const tile = noise(64, 48)

    const encoded = await encodeTile(tile)

    expect((await sharp(encoded).metadata()).format).toBe('webp')
    const { data } = await sharp(encoded)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect(data.equals(tile.data)).toBe(true)
  })
})
