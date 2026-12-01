import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { PREVIEW_MAX_SIZE, SharpImageEngine } from './image-engine.ts'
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

async function rawOf(
  file: string,
): Promise<{ data: Buffer; width: number; height: number; channels: number }> {
  const { data, info } = await sharp(file)
    .raw()
    .toBuffer({ resolveWithObject: true })
  return {
    data,
    width: info.width,
    height: info.height,
    channels: info.channels,
  }
}

function at(name: string): string {
  return path.join(directory, name)
}

describe('SharpImageEngine.previewCopy', () => {
  it('writes a lossless WebP with exactly the pixels of an image no larger than the preview size', async () => {
    const pixels = noise(40, 30, 3)
    await sharp(pixels, { raw: { width: 40, height: 30, channels: 3 } })
      .png()
      .toFile(at('small.png'))

    const output = await engine.previewCopy(at('small.png'), at('copy.webp'))

    expect(output).toMatchObject({
      format: 'webp',
      width: 40,
      height: 30,
      pictureWidth: 40,
      pictureHeight: 30,
    })
    expect((await sharp(at('copy.webp')).metadata()).format).toBe('webp')
    const copy = await rawOf(at('copy.webp'))
    expect(copy.channels).toBe(3)
    expect(copy.data.equals(pixels)).toBe(true)
  })

  it('shrinks the longest side to the preview size and reports the size of the image itself', async () => {
    await sharp({
      create: { width: 3000, height: 2000, channels: 3, background: '#3366aa' },
    })
      .png()
      .toFile(at('large.png'))

    const output = await engine.previewCopy(at('large.png'), at('copy.webp'))

    expect(output).toMatchObject({
      width: PREVIEW_MAX_SIZE,
      height: 1707,
      pictureWidth: 3000,
      pictureHeight: 2000,
    })
    const metadata = await sharp(at('copy.webp')).metadata()
    expect([metadata.width, metadata.height]).toEqual([PREVIEW_MAX_SIZE, 1707])
  })

  it('turns a photo upright, so the browser does not have to', async () => {
    await sharp({
      create: { width: 30, height: 20, channels: 3, background: '#ff0000' },
    })
      .jpeg()
      .withMetadata({ orientation: ROTATED_A_QUARTER })
      .toFile(at('turned.jpg'))

    const output = await engine.previewCopy(at('turned.jpg'), at('copy.webp'))

    expect(output).toMatchObject({ width: 20, height: 30 })
    const metadata = await sharp(at('copy.webp')).metadata()
    expect([metadata.width, metadata.height]).toEqual([20, 30])
    expect(metadata.orientation).toBeUndefined()
  })

  it('keeps transparency as it is', async () => {
    const pixels = noise(16, 12, 4)
    await sharp(pixels, { raw: { width: 16, height: 12, channels: 4 } })
      .png()
      .toFile(at('clear.png'))

    await engine.previewCopy(at('clear.png'), at('copy.webp'))

    const copy = await rawOf(at('copy.webp'))
    expect(copy.channels).toBe(4)
    expect(copy.data.equals(pixels)).toBe(true)
  })

  it('writes the colours in sRGB whatever the image was saved in', async () => {
    await sharp({
      create: { width: 20, height: 20, channels: 3, background: '#20a060' },
    })
      .toColourspace('cmyk')
      .jpeg()
      .toFile(at('print.jpg'))
    expect((await sharp(at('print.jpg')).metadata()).space).toBe('cmyk')

    await engine.previewCopy(at('print.jpg'), at('copy.webp'))

    const metadata = await sharp(at('copy.webp')).metadata()
    expect(metadata.space).toBe('srgb')
    expect(metadata.channels).toBe(3)
  })

  it('fails with a RenderError on what is not an image, and leaves no file behind', async () => {
    await writeFile(at('broken.png'), 'not an image')

    await expect(
      engine.previewCopy(at('broken.png'), at('copy.webp')),
    ).rejects.toBeInstanceOf(RenderError)
    expect((await readdir(directory)).sort()).toEqual(['broken.png'])
  })
})
