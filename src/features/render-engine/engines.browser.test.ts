import { afterEach, describe, expect, it } from 'vitest'

import {
  RenderEngineError,
  TextureSizeError,
} from '@/features/render-engine/render-engine-errors'
import { PRESENT_ROOM_SIDE } from '@/features/render-engine/present-canvas'
import { RenderProgram } from '@/features/render-engine/programs'
import {
  PassBlend,
  PixelSourceKind,
  TextureFormat,
} from '@/features/render-engine/renderer'
import type {
  Pixels,
  Renderer,
  RendererTexture,
} from '@/features/render-engine/renderer'
import { countCanvasReads } from '@/features/render-engine/testing/browser/canvas-reads'
import {
  countCanvasResizes,
  watchCanvasSizes,
} from '@/features/render-engine/testing/browser/canvas-resizes'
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

async function start(
  engine: (typeof ENGINES)[number],
  canvas?: OffscreenCanvas,
): Promise<Renderer> {
  const renderer = await startRenderer(engine, canvas)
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

const RED = [255, 0, 0, 255] as const
const BLUE = [0, 0, 255, 255] as const

function solid(
  width: number,
  height: number,
  colour: readonly [number, number, number, number],
): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let at = 0; at < data.length; at += 4) data.set(colour, at)
  return { width, height, data }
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

  it('keeps colour premultiplied by alpha in 8 bits and gives it back straight, each cut down to a whole level as Sharp’s premultiply and unpremultiply do', async () => {
    const renderer = await start(engine)
    const input = upload(renderer, PICTURE)
    const premultiplied = renderer.createTexture(PICTURE)
    const output = renderer.createTexture(PICTURE)
    renderer.runPass({
      program: RenderProgram.Convert,
      inputs: [input],
      uniforms: [0, 1],
      output: premultiplied,
    })
    renderer.runPass({
      program: RenderProgram.Convert,
      inputs: [premultiplied],
      uniforms: [1, 0],
      output,
    })
    expect(Array.from((await renderer.readPixels(premultiplied)).data)).toEqual(
      [
        255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 5, 10, 15, 128, 0, 0, 0,
        1, 0, 0, 0, 0,
      ],
    )
    expect(Array.from((await renderer.readPixels(output)).data)).toEqual([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 9, 19, 29, 128, 0, 0, 0,
      1, 0, 0, 0, 0,
    ])
  })

  it('draws only the part of a picture it is given, leaving the rest', async () => {
    const renderer = await start(engine)
    const output = upload(renderer, OPAQUE)
    renderer.runPass({
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 1],
      output,
      region: { left: 1, top: 1, width: 2, height: 1 },
    })
    const expected = Uint8Array.from(OPAQUE.data)
    expected.set([0, 0, 0, 255, 0, 0, 0, 255], 16)
    expect((await renderer.readPixels(output)).data).toEqual(expected)
  })

  it('puts premultiplied colour over what a picture holds', async () => {
    const renderer = await start(engine)
    const output = renderer.createTexture({ width: 1, height: 1 })
    renderer.runPass({
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 0],
      output,
    })
    for (let times = 0; times < 2; times += 1) {
      renderer.runPass({
        program: RenderProgram.Fill,
        inputs: [],
        uniforms: [0.5, 0, 0, 0.5],
        output,
        blend: PassBlend.Over,
      })
    }
    // Half is kept as 128 of 255, so the second coat gives 0.5 + 128 / 255 × 0.5.
    expect(Array.from((await renderer.readPixels(output)).data)).toEqual([
      192, 0, 0, 192,
    ])
  })

  it('copies part of one picture into another', async () => {
    const renderer = await start(engine)
    const from = upload(renderer, PICTURE)
    const to = upload(renderer, OPAQUE)
    renderer.copyRegion(from, { left: 1, top: 0, width: 2, height: 1 }, to, {
      left: 0,
      top: 1,
    })
    const expected = Uint8Array.from(OPAQUE.data)
    expected.set(PICTURE.data.subarray(4, 12), 12)
    expect((await renderer.readPixels(to)).data).toEqual(expected)
  })

  it('keeps colour in a float picture unrounded, and gives it back in 8 bits as libvips casts it', async () => {
    const renderer = await start(engine)
    const input = upload(renderer, PICTURE)
    const float = renderer.createTexture(PICTURE, TextureFormat.Rgba32Float)
    const output = renderer.createTexture(PICTURE)
    renderer.runPass({
      program: RenderProgram.StrokeOpen,
      inputs: [input],
      uniforms: [],
      output: float,
    })
    renderer.runPass({
      program: RenderProgram.StrokeClose,
      inputs: [float],
      uniforms: [],
      output,
    })
    const expected = Uint8Array.from(PICTURE.data)
    expected.set([0, 0, 0, 0], 20)
    expect((await renderer.readPixels(output)).data).toEqual(expected)
  })

  it('refuses to upload, read back or copy into 8 bits a float picture', async () => {
    const renderer = await start(engine)
    const float = renderer.createTexture(PICTURE, TextureFormat.Rgba32Float)
    const eightBit = renderer.createTexture(PICTURE)
    expect(() =>
      renderer.upload(float, { kind: PixelSourceKind.Pixels, pixels: PICTURE }),
    ).toThrow(RenderEngineError)
    await expect(renderer.readPixels(float)).rejects.toThrow(RenderEngineError)
    expect(() =>
      renderer.copyRegion(
        float,
        { left: 0, top: 0, width: 1, height: 1 },
        eightBit,
        {
          left: 0,
          top: 0,
        },
      ),
    ).toThrow(RenderEngineError)
  })

  it('draws a program once for each instance, each over what the others drew', async () => {
    const renderer = await start(engine)
    const output = renderer.createTexture({ width: 16, height: 8 })
    renderer.runPass({
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 0, 0, 0],
      output,
    })
    const everywhere = [-100, -100, 100, -100, 100, 100, -100, 100]
    renderer.runPass({
      program: RenderProgram.Dab,
      inputs: [],
      uniforms: [16, 8, 1, 0, 0, 1, 1, ...everywhere],
      output,
      blend: PassBlend.Over,
      instances: new Float32Array([4, 4, 2, 2, 12, 4, 1.5, 1.5]),
    })
    const { data } = await renderer.readPixels(output)
    const pixel = (x: number, y: number): number[] =>
      Array.from(data.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 4))
    expect(pixel(3, 3)).toEqual([255, 0, 0, 255])
    expect(pixel(8, 4)).toEqual([0, 0, 0, 0])
    expect(pixel(11, 3)).toEqual([255, 0, 0, 255])
    expect(pixel(15, 7)).toEqual([0, 0, 0, 0])
  })

  it('refuses instances for a program drawn once over its output', async () => {
    const renderer = await start(engine)
    const output = renderer.createTexture({ width: 1, height: 1 })
    expect(() =>
      renderer.runPass({
        program: RenderProgram.Fill,
        inputs: [],
        uniforms: [0, 0, 0, 0],
        output,
        instances: new Float32Array([1, 2, 3, 4]),
      }),
    ).toThrow(RenderEngineError)
  })

  it('presents a picture as a frame of its size, upright', async () => {
    const renderer = await start(engine)
    const texture = upload(renderer, OPAQUE)
    const [frame] = await renderer.present([texture])
    if (frame === undefined) throw new Error('No frame.')
    expect([frame.width, frame.height]).toEqual([3, 2])
    expect(bitmapPixels(frame)).toEqual(OPAQUE.data)
    frame.close()
  })

  it('presents the pictures of a render together, each as its own frame, reading its canvas back once', async () => {
    const renderer = await start(engine)
    const pictures = [OPAQUE, solid(5, 7, BLUE), solid(8, 6, RED)]
    const textures = pictures.map((pixels) => upload(renderer, pixels))
    const reads = countCanvasReads()
    let frames: ImageBitmap[]
    try {
      frames = await renderer.present(textures)
      expect(reads.count).toBe(1)
    } finally {
      reads.stop()
    }
    for (const [index, frame] of frames.entries()) {
      const pixels = pictures[index]
      expect([frame.width, frame.height]).toEqual([
        pixels?.width,
        pixels?.height,
      ])
      expect(bitmapPixels(frame)).toEqual(pixels?.data)
      frame.close()
    }
  })

  it('reads more pictures than its room holds a room at a time, never growing its canvas past the room', async () => {
    const renderer = await start(engine)
    const colours = [RED, BLUE, RED, BLUE, RED]
    const pictures = colours.map((colour) => solid(512, 512, colour))
    const textures = pictures.map((pixels) => upload(renderer, pixels))
    const reads = countCanvasReads()
    const sizes = watchCanvasSizes()
    let frames: ImageBitmap[]
    try {
      frames = await renderer.present(textures)
      expect(reads.count).toBe(2)
      expect(sizes.largest).toEqual({
        width: PRESENT_ROOM_SIDE,
        height: PRESENT_ROOM_SIDE,
      })
    } finally {
      reads.stop()
      sizes.stop()
    }
    for (const [index, frame] of frames.entries()) {
      expect(bitmapPixels(frame)).toEqual(pictures[index]?.data)
      frame.close()
    }
  })

  it('does not resize its canvas for a picture no bigger than one it has presented (decision 38)', async () => {
    const renderer = await start(engine)
    const textures = [
      solid(8, 8, RED),
      OPAQUE,
      solid(8, 8, BLUE),
      solid(5, 7, RED),
    ].map((pixels) => upload(renderer, pixels))
    const [first, ...rest] = textures
    if (first === undefined) throw new Error('No picture.')
    for (const frame of await renderer.present([first])) frame.close()
    const resizes = countCanvasResizes()
    try {
      for (const texture of rest) {
        for (const frame of await renderer.present([texture])) frame.close()
      }
      expect(resizes.count).toBe(0)
    } finally {
      resizes.stop()
    }
  })

  describe('showing pictures on a canvas it is given, as the page’s is (decision 41)', () => {
    /** The pixels of the canvas's top left corner, as the page would show them. */
    async function shownPixels(
      canvas: OffscreenCanvas,
      width: number,
      height: number,
    ): Promise<Uint8Array> {
      const bitmap = await createImageBitmap(canvas, 0, 0, width, height)
      try {
        return bitmapPixels(bitmap)
      } finally {
        bitmap.close()
      }
    }

    function pixelAt(
      pixels: Uint8Array,
      width: number,
      x: number,
      y: number,
    ): number[] {
      const at = (y * width + x) * 4
      return [...pixels.subarray(at, at + 4)]
    }

    it('draws each picture at its place from the top left corner, upright, and nothing else', async () => {
      const canvas = new OffscreenCanvas(1, 1)
      const renderer = await start(engine, canvas)
      const size = renderer.show({ width: 8, height: 4 }, [
        { texture: upload(renderer, OPAQUE), left: 0, top: 0 },
        { texture: upload(renderer, solid(2, 2, BLUE)), left: 5, top: 2 },
      ])
      expect(size).toEqual({ width: canvas.width, height: canvas.height })
      expect(size).toEqual({
        width: PRESENT_ROOM_SIDE,
        height: PRESENT_ROOM_SIDE,
      })
      const pixels = await shownPixels(canvas, 8, 4)
      for (let y = 0; y < OPAQUE.height; y += 1) {
        for (let x = 0; x < OPAQUE.width; x += 1) {
          expect(pixelAt(pixels, 8, x, y)).toEqual(
            pixelAt(OPAQUE.data, OPAQUE.width, x, y),
          )
        }
      }
      expect(pixelAt(pixels, 8, 5, 2)).toEqual([...BLUE])
      expect(pixelAt(pixels, 8, 6, 3)).toEqual([...BLUE])
      expect(pixelAt(pixels, 8, 4, 0)).toEqual([0, 0, 0, 0])
      expect(pixelAt(pixels, 8, 4, 3)).toEqual([0, 0, 0, 0])
    })

    it('shows only what it is asked to after a present drew on the same canvas, without resizing it', async () => {
      const canvas = new OffscreenCanvas(1, 1)
      const renderer = await start(engine, canvas)
      const blue = upload(renderer, solid(2, 2, BLUE))
      const red = upload(renderer, solid(8, 8, RED))
      renderer.show({ width: 4, height: 4 }, [
        { texture: blue, left: 1, top: 1 },
      ])
      const resizes = countCanvasResizes()
      try {
        const presented = renderer.present([red])
        renderer.show({ width: 4, height: 4 }, [
          { texture: blue, left: 1, top: 1 },
        ])
        const pixels = await shownPixels(canvas, 8, 8)
        const [frame] = await presented
        if (frame === undefined) throw new Error('No frame.')
        expect(bitmapPixels(frame)).toEqual(solid(8, 8, RED).data)
        frame.close()
        expect(pixelAt(pixels, 8, 1, 1)).toEqual([...BLUE])
        expect(pixelAt(pixels, 8, 2, 2)).toEqual([...BLUE])
        expect(pixelAt(pixels, 8, 0, 0)).toEqual([0, 0, 0, 0])
        expect(pixelAt(pixels, 8, 5, 5)).toEqual([0, 0, 0, 0])
        expect(resizes.count).toBe(0)
      } finally {
        resizes.stop()
      }
    })

    it('grows its canvas for a surface bigger than it, and never shrinks it', async () => {
      const canvas = new OffscreenCanvas(1, 1)
      const renderer = await start(engine, canvas)
      const blue = upload(renderer, solid(2, 2, BLUE))
      const wide = PRESENT_ROOM_SIDE + 16
      expect(
        renderer.show({ width: wide, height: 4 }, [
          { texture: blue, left: wide - 2, top: 0 },
        ]),
      ).toEqual({ width: wide, height: PRESENT_ROOM_SIDE })
      const pixels = await shownPixels(canvas, wide, 2)
      expect(pixelAt(pixels, wide, wide - 1, 1)).toEqual([...BLUE])
      expect(
        renderer.show({ width: 4, height: 4 }, [
          { texture: blue, left: 0, top: 0 },
        ]),
      ).toEqual({ width: wide, height: PRESENT_ROOM_SIDE })
    })

    it('refuses a surface bigger than the GPU holds', async () => {
      const renderer = await start(engine, new OffscreenCanvas(1, 1))
      const blue = upload(renderer, solid(2, 2, BLUE))
      expect(() =>
        renderer.show({ width: renderer.maxTextureSize + 1, height: 4 }, [
          { texture: blue, left: 0, top: 0 },
        ]),
      ).toThrow(TextureSizeError)
    })
  })

  it('readies every program before its first pass, and draws with each as before', async () => {
    const renderer = await start(engine)
    for (const program of Object.values(RenderProgram)) {
      renderer.prepare(program)
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
    const picture = upload(renderer, OPAQUE)
    const copy = renderer.createTexture(OPAQUE)
    renderer.runPass({
      program: RenderProgram.Copy,
      inputs: [picture],
      uniforms: [],
      output: copy,
    })
    expect(await renderer.readPixels(copy)).toEqual(OPAQUE)
    const [frame] = await renderer.present([copy])
    if (frame === undefined) throw new Error('No frame.')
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
