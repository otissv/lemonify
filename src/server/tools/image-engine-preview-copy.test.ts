import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import { pyramidBytes, pyramidLevels } from '@/lib/images/tile-pyramid'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'
import { readTile } from './pyramid-file.ts'
import { RenderError } from './render-error.ts'

const engine = new SharpImageEngine()
/** EXIF orientation 6: the camera was turned a quarter clockwise, so the picture shows rotated. */
const ROTATED_A_QUARTER = 6

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-preview-copy-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

/** Pixels that differ from each other, so a lossy encoding would show. */
function noise(width: number, height: number, channels: 3 | 4): Buffer {
  const data = Buffer.alloc(width * height * channels)
  for (let index = 0; index < data.length; index += 1) {
    data[index] = (index * 97 + (index >> 3) * 31) % 256
  }
  return data
}

function opaque(rgb: Buffer): Buffer {
  const rgba = Buffer.alloc((rgb.length / 3) * 4)
  for (let pixel = 0; pixel < rgb.length / 3; pixel += 1) {
    rgb.copy(rgba, pixel * 4, pixel * 3, pixel * 3 + 3)
    rgba[pixel * 4 + 3] = 255
  }
  return rgba
}

function at(name: string): string {
  return path.join(directory, name)
}

describe('SharpImageEngine.previewCopy, the tile pyramid the browser engines draw from (decisions 4 and 27)', () => {
  it('keeps every pixel of the image exactly, as RGBA', async () => {
    const pixels = noise(40, 30, 3)
    await sharp(pixels, { raw: { width: 40, height: 30, channels: 3 } })
      .png()
      .toFile(at('small.png'))

    const output = await engine.previewCopy(at('small.png'), at('copy.pyramid'))

    expect(output).toMatchObject({
      format: 'pyramid',
      width: 40,
      height: 30,
      pictureWidth: 40,
      pictureHeight: 30,
      bytes: pyramidBytes({ width: 40, height: 30 }),
    })
    const tile = await readTile(at('copy.pyramid'), output, 0, 0, 0)
    expect(tile.data.equals(opaque(pixels))).toBe(true)
  })

  it('keeps a large image at its full size, with every smaller level', async () => {
    await sharp({
      create: { width: 3000, height: 2000, channels: 3, background: '#3366aa' },
    })
      .png()
      .toFile(at('large.png'))

    const output = await engine.previewCopy(at('large.png'), at('copy.pyramid'))

    expect(output).toMatchObject({ width: 3000, height: 2000 })
    const levels = pyramidLevels(output)
    const top = await readTile(
      at('copy.pyramid'),
      output,
      levels.length - 1,
      0,
      0,
    )
    expect([top.width, top.height]).toEqual([375, 250])
    expect(Array.from(top.data.subarray(0, 4))).toEqual([0x33, 0x66, 0xaa, 255])
  })

  it('turns a photo upright, so the browser does not have to', async () => {
    await sharp({
      create: { width: 30, height: 20, channels: 3, background: '#ff0000' },
    })
      .jpeg()
      .withMetadata({ orientation: ROTATED_A_QUARTER })
      .toFile(at('turned.jpg'))

    const output = await engine.previewCopy(
      at('turned.jpg'),
      at('copy.pyramid'),
    )

    expect(output).toMatchObject({ width: 20, height: 30 })
  })

  it('keeps transparency as it is', async () => {
    const pixels = noise(16, 12, 4)
    await sharp(pixels, { raw: { width: 16, height: 12, channels: 4 } })
      .png()
      .toFile(at('clear.png'))

    const output = await engine.previewCopy(at('clear.png'), at('copy.pyramid'))

    const tile = await readTile(at('copy.pyramid'), output, 0, 0, 0)
    expect(tile.data.equals(pixels)).toBe(true)
  })

  it('writes the colours in sRGB whatever the image was saved in', async () => {
    await sharp({
      create: { width: 20, height: 20, channels: 3, background: '#20a060' },
    })
      .toColourspace('cmyk')
      .jpeg()
      .toFile(at('print.jpg'))
    expect((await sharp(at('print.jpg')).metadata()).space).toBe('cmyk')
    const expected = await sharp(at('print.jpg'))
      .toColourspace('srgb')
      .ensureAlpha()
      .raw()
      .toBuffer()

    const output = await engine.previewCopy(at('print.jpg'), at('copy.pyramid'))

    const tile = await readTile(at('copy.pyramid'), output, 0, 0, 0)
    expect(tile.data.equals(expected)).toBe(true)
  })

  it('fails with a RenderError on what is not an image, and leaves no file behind', async () => {
    await writeFile(at('broken.png'), 'not an image')

    await expect(
      engine.previewCopy(at('broken.png'), at('copy.pyramid')),
    ).rejects.toBeInstanceOf(RenderError)
    expect((await readdir(directory)).sort()).toEqual(['broken.png'])
  })

  it('writes a pipeline’s picture as tiles too', async () => {
    const output = await engine.render({
      input: {
        kind: 'canvas',
        canvas: { width: 600, height: 20, background: '#ff000080' },
      },
      steps: [],
      target: { kind: EngineTargetKind.Tiles },
      output: at('picture.pyramid'),
    })

    expect(output).toMatchObject({ width: 600, height: 20, format: 'pyramid' })
    const tile = await readTile(at('picture.pyramid'), output, 0, 1, 0)
    expect([tile.width, tile.height]).toEqual([88, 20])
  })

  it('writes the picture the steps made in the colours they left it in, as RGBA, when a step turns it black and white', async () => {
    const output = await engine.render({
      input: {
        kind: 'canvas',
        canvas: { width: 4, height: 2, background: '#ff0000' },
      },
      steps: [createSharpStep('toColourspace', { colourspace: 'b-w' })],
      target: { kind: EngineTargetKind.Tiles },
      output: at('grey.pyramid'),
    })
    const grey = await sharp({
      create: { width: 4, height: 2, channels: 3, background: '#ff0000' },
    })
      .toColourspace('b-w')
      .raw()
      .toBuffer()

    const tile = await readTile(at('grey.pyramid'), output, 0, 0, 0)

    expect(tile.data.length).toBe(4 * 2 * 4)
    const value = grey[0] ?? 0
    expect(value).not.toBe(255)
    expect([...tile.data.subarray(0, 4)]).toEqual([value, value, value, 255])
  })
})
