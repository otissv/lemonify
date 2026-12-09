import { describe, expect, it, vi } from 'vitest'

import { MaskImageLoader } from '@/features/documents/mask-image-loader'
import { PictureLoader } from '@/features/documents/picture-loader'
import { TILE_SIZE } from '@/lib/images/tile-pyramid'

/** A bitmap stand-in that knows its size and the tile it is, so its pixels can be made from where it lies. */
interface FakeBitmap {
  width: number
  height: number
  column: number
  row: number
  close: () => void
}

function loaderFor(width: number, height: number) {
  const closed: FakeBitmap[] = []
  const tile = vi.fn(
    async (_picture: string, address: { column: number; row: number }) => {
      const bitmap: FakeBitmap = {
        width: Math.min(TILE_SIZE, width - address.column * TILE_SIZE),
        height: Math.min(TILE_SIZE, height - address.row * TILE_SIZE),
        column: address.column,
        row: address.row,
        close: () => closed.push(bitmap),
      }
      return bitmap as unknown as ImageBitmap
    },
  )
  const pictures = new PictureLoader({
    info: async () => ({ width, height }),
    tile,
  })
  const tilePixels = (bitmap: ImageBitmap): Uint8ClampedArray => {
    const fake = bitmap as unknown as FakeBitmap
    const pixels = new Uint8ClampedArray(fake.width * fake.height * 4)
    for (let at = 0; at < pixels.length; at += 4) {
      pixels[at] = fake.column
      pixels[at + 1] = fake.row
      pixels[at + 3] = 255
    }
    return pixels
  }
  return { loader: new MaskImageLoader(pictures, tilePixels), tile, closed }
}

describe('the library images masks read in the browser (masks decision 23)', () => {
  it('puts the full-size tiles of the preview copy together, and closes each tile', async () => {
    const width = TILE_SIZE + 10
    const height = 20
    const { loader, closed } = loaderFor(width, height)

    const pixels = await loader.pixels('/copy', new AbortController().signal)

    expect({ width: pixels.width, height: pixels.height }).toEqual({
      width,
      height,
    })
    const at = (x: number, y: number) => (y * width + x) * 4
    expect(pixels.data[at(0, 0)]).toBe(0)
    expect(pixels.data[at(TILE_SIZE + 5, 19)]).toBe(1)
    expect(pixels.data[at(TILE_SIZE + 5, 19) + 3]).toBe(255)
    expect(closed).toHaveLength(2)
  })

  it('reads an image once for every drawing that wants it', async () => {
    const { loader, tile } = loaderFor(30, 30)
    const signal = new AbortController().signal

    await Promise.all([
      loader.pixels('/copy', signal),
      loader.pixels('/copy', signal),
    ])
    await loader.pixels('/copy', signal)

    expect(tile).toHaveBeenCalledTimes(1)
  })
})
