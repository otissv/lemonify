import { afterEach, describe, expect, it } from 'vitest'

import { encodeLut, identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'
import { LutTileClient } from '@/features/luts/lut-tile-client'
import { LUT_TILE_SIZE } from '@/features/luts/lut-tile'
import { startLutTileWorker } from '@/features/luts/lut-tile-worker-start'

const urls: string[] = []
const clients: LutTileClient[] = []

afterEach(() => {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url)
  for (const client of clients.splice(0)) client.destroy()
})

function started(): LutTileClient {
  const client = new LutTileClient(startLutTileWorker)
  clients.push(client)
  return client
}

function urlOf(blob: Blob): string {
  const url = URL.createObjectURL(blob)
  urls.push(url)
  return url
}

type Band = { from: number; to: number; colour: string }

/** A PNG as wide and tall as given, painted in vertical bands. */
async function pictureUrl(
  width: number,
  height: number,
  bands: ReadonlyArray<Band>,
): Promise<string> {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('No 2D context.')
  for (const { from, to, colour } of bands) {
    context.fillStyle = colour
    context.fillRect(from, 0, to - from, height)
  }
  return urlOf(await canvas.convertToBlob({ type: 'image/png' }))
}

function lutUrlOf(lut: Lut): string {
  return urlOf(new Blob([encodeLut(lut).slice()]))
}

function inverting(): Lut {
  const lut = identityLut(2)
  lut.values = lut.values.map((value) => 1 - value)
  return lut
}

function pixelAt(pixels: Uint8ClampedArray, x: number, y: number): number[] {
  const at = (y * LUT_TILE_SIZE + x) * 4
  return [...pixels.subarray(at, at + 4)]
}

const never = new AbortController().signal

describe('the LUT picture worker', () => {
  it('shows the middle square of a wide picture through a LUT, at the tile size', async () => {
    const client = started()
    const sample = await pictureUrl(400, 200, [
      { from: 0, to: 100, colour: '#ff0000' },
      { from: 100, to: 300, colour: '#00ff00' },
      { from: 300, to: 400, colour: '#ff0000' },
    ])
    await client.setSample(sample)

    const pixels = await client.tile(lutUrlOf(inverting()), never)

    expect(pixels).toHaveLength(LUT_TILE_SIZE * LUT_TILE_SIZE * 4)
    for (const [x, y] of [
      [0, 0],
      [LUT_TILE_SIZE - 1, 0],
      [128, 128],
      [0, LUT_TILE_SIZE - 1],
      [LUT_TILE_SIZE - 1, LUT_TILE_SIZE - 1],
    ] as const) {
      expect(pixelAt(pixels, x, y)).toEqual([255, 0, 255, 255])
    }
  })

  it('leaves a picture as it is through the identity LUT', async () => {
    const client = started()
    await client.setSample(
      await pictureUrl(64, 64, [{ from: 0, to: 64, colour: '#336699' }]),
    )

    const pixels = await client.tile(lutUrlOf(identityLut(2)), never)

    expect(pixelAt(pixels, 100, 100)).toEqual([0x33, 0x66, 0x99, 255])
  })

  it('draws every LUT on the newest picture', async () => {
    const client = started()
    await client.setSample(
      await pictureUrl(64, 64, [{ from: 0, to: 64, colour: '#ff0000' }]),
    )
    await client.setSample(
      await pictureUrl(64, 64, [{ from: 0, to: 64, colour: '#0000ff' }]),
    )

    const pixels = await client.tile(lutUrlOf(identityLut(2)), never)

    expect(pixelAt(pixels, 10, 10)).toEqual([0, 0, 255, 255])
  })

  it('says when the picture cannot be opened', async () => {
    const client = started()
    const notAPicture = urlOf(new Blob(['not a picture']))

    await expect(client.setSample(notAPicture)).rejects.toThrow(
      'The picture to preview the LUTs on could not be opened.',
    )
  })

  it('says when the picture cannot be read', async () => {
    const client = started()
    const gone = urlOf(new Blob(['x']))
    URL.revokeObjectURL(gone)

    await expect(client.setSample(gone)).rejects.toThrow(
      'The picture to preview the LUTs on could not be read.',
    )
  })

  it('fails a LUT that is not a stored LUT, and goes on with the next', async () => {
    const client = started()
    await client.setSample(
      await pictureUrl(64, 64, [{ from: 0, to: 64, colour: '#00ff00' }]),
    )

    await expect(
      client.tile(urlOf(new Blob(['garbage'])), never),
    ).rejects.toThrow()
    const pixels = await client.tile(lutUrlOf(inverting()), never)

    expect(pixelAt(pixels, 10, 10)).toEqual([255, 0, 255, 255])
  })
})
