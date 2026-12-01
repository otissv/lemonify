// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  FilePaintCheckpoints,
  MAX_CHECKPOINT_SIDE,
} from './paint-checkpoints.ts'
import type { PaintRaster } from './paint-renderer.ts'
import { FileRenderStore, RenderKind } from './render-store.ts'

const KEY = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)

let directory = ''

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-checkpoints-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

function raster(
  width: number,
  height: number,
  left: number,
  top: number,
): PaintRaster {
  const data = Buffer.alloc(width * height * 4)
  for (let at = 0; at < data.length; at += 1) data[at] = (at * 37) % 256
  return { image: { data, width, height }, left, top }
}

describe('FilePaintCheckpoints', () => {
  it('gives back exactly the painting it kept, with where it sits', async () => {
    const checkpoints = new FilePaintCheckpoints(
      new FileRenderStore(directory, Number.MAX_SAFE_INTEGER),
    )
    const kept = raster(7, 5, -3, 11)

    await checkpoints.write(KEY, kept)
    const read = await checkpoints.read(KEY)

    expect(read?.left).toBe(-3)
    expect(read?.top).toBe(11)
    expect([read?.image.width, read?.image.height]).toEqual([7, 5])
    expect(read?.image.data.equals(kept.image.data)).toBe(true)
  })

  it('has nothing for a key it never kept', async () => {
    const checkpoints = new FilePaintCheckpoints(
      new FileRenderStore(directory, Number.MAX_SAFE_INTEGER),
    )

    expect(await checkpoints.read(KEY)).toBeUndefined()
  })

  it('does not keep a painting too wide to store, which is drawn again instead', async () => {
    const checkpoints = new FilePaintCheckpoints(
      new FileRenderStore(directory, Number.MAX_SAFE_INTEGER),
    )

    await checkpoints.write(KEY, raster(MAX_CHECKPOINT_SIDE + 1, 1, 0, 0))

    expect(await checkpoints.read(KEY)).toBeUndefined()
  })

  it('treats a damaged checkpoint as missing', async () => {
    const store = new FileRenderStore(directory, Number.MAX_SAFE_INTEGER)
    const checkpoints = new FilePaintCheckpoints(store)
    await checkpoints.write(KEY, raster(4, 4, 0, 0))
    const file = await store.find(RenderKind.PaintCheckpoint, KEY)
    await writeFile(file ?? '', 'not an image')

    expect(await checkpoints.read(KEY)).toBeUndefined()
  })

  it("shares the render cache's room, so old checkpoints are thrown away", async () => {
    const checkpoints = new FilePaintCheckpoints(
      new FileRenderStore(directory, 1),
    )

    await checkpoints.write(KEY, raster(8, 8, 0, 0))
    await checkpoints.write(OTHER, raster(8, 8, 0, 0))

    expect(await checkpoints.read(KEY)).toBeUndefined()
    expect(await checkpoints.read(OTHER)).toBeDefined()
  })
})
