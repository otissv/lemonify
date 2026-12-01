import { afterEach, describe, expect, it } from 'vitest'

import { TextureSizeError } from '@/features/render-engine/render-engine-errors'
import { RenderProgram } from '@/features/render-engine/programs'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type {
  Pixels,
  Renderer,
  RendererTexture,
} from '@/features/render-engine/renderer'
import {
  enginesUnderTest,
  loseDevice,
  startRenderer,
  waitFor,
} from '@/features/render-engine/testing/browser/engines-under-test'

/** Three by two, every pixel different, with see-through and half see-through pixels, so a flip, a swap of channels or premultiplied alpha shows. */
const PICTURE: Pixels = {
  width: 3,
  height: 2,
  data: new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 20, 30, 128, 200, 100,
    50, 1, 7, 8, 9, 0,
  ]),
}

const OPAQUE: Pixels = {
  width: 3,
  height: 2,
  data: new Uint8Array([
    255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 20, 30, 255, 200, 100,
    50, 255, 7, 8, 9, 255,
  ]),
}

let renderers: Renderer[] = []

afterEach(() => {
  for (const renderer of renderers) renderer.destroy()
  renderers = []
})

async function start(engine: (typeof ENGINES)[number]): Promise<Renderer> {
  const renderer = await startRenderer(engine)
  renderers.push(renderer)
  return renderer
}

function upload(renderer: Renderer, pixels: Pixels): RendererTexture {
  const texture = renderer.createTexture(pixels)
  renderer.upload(texture, { kind: PixelSourceKind.Pixels, pixels })
  return texture
}

async function bitmapOf(pixels: Pixels): Promise<ImageBitmap> {
  const image = new ImageData(
    new Uint8ClampedArray(pixels.data),
    pixels.width,
    pixels.height,
  )
  return createImageBitmap(image, {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
}

function bitmapPixels(bitmap: ImageBitmap): Uint8Array {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('No 2D context.')
  context.drawImage(bitmap, 0, 0)
  return new Uint8Array(
    context.getImageData(0, 0, bitmap.width, bitmap.height).data,
  )
}

const ENGINES = enginesUnderTest()

describe.each(ENGINES)('the $kind engine', (engine) => {
  it('says which engine it is and how big a picture it holds', async () => {
    const renderer = await start(engine)
    expect(renderer.kind).toBe(engine.kind)
    expect(renderer.maxTextureSize).toBeGreaterThanOrEqual(4096)
  })

  it('reads back exactly the pixels it was given, top row first, alpha not premultiplied', async () => {
    const renderer = await start(engine)
    const texture = upload(renderer, PICTURE)
    expect(await renderer.readPixels(texture)).toEqual(PICTURE)
  })

  it('reads back a picture wider than one row of a copy buffer', async () => {
    const renderer = await start(engine)
    const wide: Pixels = {
      width: 67,
      height: 3,
      data: Uint8Array.from({ length: 67 * 3 * 4 }, (_, at) => (at * 7) % 256),
    }
    const texture = upload(renderer, wide)
    expect(await renderer.readPixels(texture)).toEqual(wide)
  })

  it('uploads a decoded image as it was decoded', async () => {
    const renderer = await start(engine)
    const bitmap = await bitmapOf(PICTURE)
    const texture = renderer.createTexture(PICTURE)
    renderer.upload(texture, { kind: PixelSourceKind.Bitmap, bitmap })
    bitmap.close()
    expect(await renderer.readPixels(texture)).toEqual(PICTURE)
  })

  it('copies a picture exactly', async () => {
    const renderer = await start(engine)
    const input = upload(renderer, PICTURE)
    const output = renderer.createTexture(PICTURE)
    renderer.runPass({
      program: RenderProgram.Copy,
      inputs: [input],
      uniforms: [],
      output,
    })
    expect(await renderer.readPixels(output)).toEqual(PICTURE)
  })

  it('fills a picture with one colour from its uniforms', async () => {
    const renderer = await start(engine)
    const output = renderer.createTexture({ width: 2, height: 2 })
    renderer.runPass({
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [1, 128 / 255, 0, 64 / 255],
      output,
    })
    const { data } = await renderer.readPixels(output)
    expect(Array.from(data)).toEqual(
      Array.from({ length: 4 }, () => [255, 128, 0, 64]).flat(),
    )
  })

  it('presents a picture as a frame of its size, upright', async () => {
    const renderer = await start(engine)
    const texture = upload(renderer, OPAQUE)
    const frame = renderer.present(texture)
    expect([frame.width, frame.height]).toEqual([3, 2])
    expect(bitmapPixels(frame)).toEqual(OPAQUE.data)
    frame.close()
  })

  it('refuses a picture bigger than the GPU holds', async () => {
    const renderer = await start(engine)
    expect(() =>
      renderer.createTexture({ width: renderer.maxTextureSize + 1, height: 1 }),
    ).toThrow(TextureSizeError)
  })

  it('reports a lost device or context', async () => {
    const renderer = await start(engine)
    let lost = 0
    renderer.onLost(() => {
      lost += 1
    })
    loseDevice(renderer)
    await waitFor(() => lost === 1)
  })

  it('does not report being destroyed as a loss', async () => {
    const renderer = await startRenderer(engine)
    let lost = 0
    renderer.onLost(() => {
      lost += 1
    })
    renderer.destroy()
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(lost).toBe(0)
  })
})
