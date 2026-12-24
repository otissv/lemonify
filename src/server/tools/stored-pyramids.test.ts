import { mkdtemp, rm, truncate } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { TILE_SIZE } from '@/lib/images/tile-pyramid'

import { NotFoundError } from '../errors.ts'
import { DamagedPyramidError, writePyramid } from './pyramid-file.ts'
import { FileRenderStore, RenderKind } from './render-store.ts'
import { StoredPyramids, TILE_MEDIA_TYPE } from './stored-pyramids.ts'

const KEY = 'a'.repeat(64)
const WIDTH = 600
const HEIGHT = 20

let directory: string
let renders: FileRenderStore
let pyramids: StoredPyramids

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-stored-pyramids-'))
  renders = new FileRenderStore(directory, Number.MAX_SAFE_INTEGER)
  pyramids = new StoredPyramids(renders)
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

/** A picture whose pixels say where they are, so a tile shows which part it holds. */
function gradient(): Buffer {
  const data = Buffer.alloc(WIDTH * HEIGHT * 4)
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      data.set([x % 256, y, Math.floor(x / 256), 255], (y * WIDTH + x) * 4)
    }
  }
  return data
}

async function store(size = { width: WIDTH, height: HEIGHT }): Promise<string> {
  const target = await renders.reserve(RenderKind.PreviewTiles, KEY)
  await writePyramid(
    { data: gradient(), width: WIDTH, height: HEIGHT },
    target.partial,
  )
  return renders.commit(target, size)
}

describe('StoredPyramids', () => {
  it('tells the size of a stored picture and the side of its tiles', async () => {
    await store()

    expect(await pyramids.info(RenderKind.PreviewTiles, KEY)).toEqual({
      width: WIDTH,
      height: HEIGHT,
      tileSize: TILE_SIZE,
    })
  })

  it('has nothing for a picture that is not stored, or whose size was not kept', async () => {
    expect(await pyramids.info(RenderKind.PreviewTiles, KEY)).toBeUndefined()
    expect(
      await pyramids.tile(RenderKind.PreviewTiles, KEY, {
        level: 0,
        column: 0,
        row: 0,
      }),
    ).toBeUndefined()

    const target = await renders.reserve(RenderKind.PreviewTiles, KEY)
    await writePyramid(
      { data: gradient(), width: WIDTH, height: HEIGHT },
      target.partial,
    )
    await renders.commit(target)

    expect(await pyramids.info(RenderKind.PreviewTiles, KEY)).toBeUndefined()
  })

  it('gives a tile as a lossless WebP holding exactly its part of the picture', async () => {
    await store()

    const tile = await pyramids.tile(RenderKind.PreviewTiles, KEY, {
      level: 0,
      column: 1,
      row: 0,
    })
    if (tile === undefined) throw new Error('No tile.')

    expect(tile.mediaType).toBe(TILE_MEDIA_TYPE)
    const { data, info } = await sharp(tile.data)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    expect([info.width, info.height, info.channels]).toEqual([88, HEIGHT, 4])
    expect(Array.from(data.subarray(0, 4))).toEqual([512 % 256, 0, 2, 255])
  })

  it('answers a tile the picture does not have as missing', async () => {
    await store()
    const missing = new NotFoundError('That tile does not exist.')

    for (const tile of [
      { level: 0, column: 2, row: 0 },
      { level: 0, column: 0, row: 1 },
      { level: 9, column: 0, row: 0 },
    ]) {
      await expect(
        pyramids.tile(RenderKind.PreviewTiles, KEY, tile),
      ).rejects.toThrow(missing)
    }
  })

  it('refuses a stored file that is not the size its picture needs', async () => {
    const file = await store()
    await truncate(file, 100)

    await expect(
      pyramids.tile(RenderKind.PreviewTiles, KEY, {
        level: 0,
        column: 0,
        row: 0,
      }),
    ).rejects.toBeInstanceOf(DamagedPyramidError)
  })

  it('has nothing when the cache lets the file go between finding and reading it', async () => {
    const file = await store()
    const find = renders.find.bind(renders)
    renders.find = async (kind, key) => {
      const found = await find(kind, key)
      await rm(file)
      return found
    }

    expect(
      await pyramids.tile(RenderKind.PreviewTiles, KEY, {
        level: 0,
        column: 0,
        row: 0,
      }),
    ).toBeUndefined()
  })

  it('gives the whole picture small enough to look at, with its own size', async () => {
    const big = { width: 2100, height: 60 }
    const target = await renders.reserve(RenderKind.PreviewTiles, KEY)
    const data = Buffer.alloc(big.width * big.height * 4, 255)
    await writePyramid({ data, ...big }, target.partial)
    await renders.commit(target, big)

    const small = await pyramids.overview(RenderKind.PreviewTiles, KEY)

    expect(small).toMatchObject({ ...big, mediaType: TILE_MEDIA_TYPE })
    const shown = await sharp(small?.data).metadata()
    expect([shown.width, shown.height]).toEqual([525, 15])
  })

  it('has nothing to show of a picture that is not stored', async () => {
    expect(
      await pyramids.overview(RenderKind.PreviewTiles, KEY),
    ).toBeUndefined()
  })
})
