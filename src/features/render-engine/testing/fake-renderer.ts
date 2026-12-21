import { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { RenderProgram } from '@/features/render-engine/programs'
import {
  checkEightBit,
  checkSameFormat,
  PixelSourceKind,
  TextureFormat,
} from '@/features/render-engine/renderer'
import type {
  CanvasSource,
  PassDraw,
  PixelSource,
  Pixels,
  Renderer,
  RendererFactory,
  RendererTexture,
  ShownPicture,
  TextureRegion,
  TextureSize,
} from '@/features/render-engine/renderer'
import { presentRoom } from '@/features/render-engine/present-canvas'
import { checkTextureSize } from '@/features/render-engine/texture-size'

const CHANNELS = 4

/** A frame as the fake renderer hands one over: its size, and whether it was closed. */
export class FakeFrame implements ImageBitmap {
  closed = false

  constructor(
    public width: number,
    public height: number,
  ) {}

  close(): void {
    this.closed = true
    this.width = 0
    this.height = 0
  }
}

/**
 * A renderer that draws on the CPU, so the core can be tested without a GPU.
 * It draws Copy, Fill and Present the way the shaders do, and records the
 * passes of the other programs, leaving their output as it was (those are
 * checked against Sharp in the engines themselves). It hands over a
 * FakeFrame for each picture it presents, and counts what it makes and
 * frees, so a test can tell that nothing is left behind. It records what
 * it is asked to show on its canvas, which it has none of.
 */
export class FakeRenderer implements Renderer {
  readonly maxTextureSize: number
  readonly textures = new Map<number, Uint8Array>()
  readonly passes: PassDraw[] = []
  created = 0
  destroyed = 0
  lost = false
  destroyedRenderer = false
  #nextId = 1
  #lostListeners = new Set<() => void>()

  constructor(
    readonly kind: RenderEngineKind = RenderEngineKind.WebGpu,
    maxTextureSize = 8192,
  ) {
    this.maxTextureSize = maxTextureSize
  }

  createTexture(
    size: TextureSize,
    format: TextureFormat = TextureFormat.Rgba8,
  ): RendererTexture {
    this.#assertUsable()
    checkTextureSize(size, this.maxTextureSize)
    const id = this.#nextId
    this.#nextId += 1
    this.textures.set(id, new Uint8Array(size.width * size.height * CHANNELS))
    this.created += 1
    return { id, width: size.width, height: size.height, format }
  }

  destroyTexture(texture: RendererTexture): void {
    if (!this.textures.delete(texture.id)) return
    this.destroyed += 1
  }

  upload(texture: RendererTexture, source: PixelSource): void {
    this.#assertUsable()
    checkEightBit(texture, 'uploaded')
    if (source.kind === PixelSourceKind.Bitmap) {
      throw new Error('The fake renderer cannot decode an ImageBitmap.')
    }
    this.#data(texture).set(source.pixels.data)
  }

  runPass(pass: PassDraw): void {
    this.#assertUsable()
    this.passes.push(pass)
    const output = this.#data(pass.output)
    const drawn = this.#drawn(pass, output)
    const { width, height } = pass.output
    const region = pass.region ?? { left: 0, top: 0, width, height }
    for (let y = region.top; y < region.top + region.height; y += 1) {
      const from = (y * width + region.left) * CHANNELS
      output.set(drawn.subarray(from, from + region.width * CHANNELS), from)
    }
  }

  copyRegion(
    from: RendererTexture,
    region: TextureRegion,
    to: RendererTexture,
    at: { left: number; top: number },
  ): void {
    this.#assertUsable()
    checkSameFormat(from, to)
    const source = this.#data(from)
    const target = this.#data(to)
    for (let row = 0; row < region.height; row += 1) {
      const start = ((region.top + row) * from.width + region.left) * CHANNELS
      target.set(
        source.subarray(start, start + region.width * CHANNELS),
        ((at.top + row) * to.width + at.left) * CHANNELS,
      )
    }
  }

  async readPixels(texture: RendererTexture): Promise<Pixels> {
    this.#assertUsable()
    checkEightBit(texture, 'read back')
    return {
      width: texture.width,
      height: texture.height,
      data: this.#data(texture).slice(),
    }
  }

  /** The textures of each present, in order. */
  readonly presentCalls: RendererTexture[][] = []

  async present(
    textures: ReadonlyArray<RendererTexture>,
  ): Promise<ImageBitmap[]> {
    this.#assertUsable()
    this.presentCalls.push([...textures])
    return textures.map(
      (texture) => new FakeFrame(texture.width, texture.height),
    )
  }

  /** The programs it was told to ready, in order. */
  readonly prepared: RenderProgram[] = []

  prepare(program: RenderProgram): void {
    this.#assertUsable()
    this.prepared.push(program)
  }

  /** What each show put on the canvas, in order. */
  readonly showCalls: Array<{ size: TextureSize; pictures: ShownPicture[] }> =
    []
  /** The size of its canvas, which only grows, as an engine's does. */
  canvas: TextureSize = { width: 1, height: 1 }

  show(size: TextureSize, pictures: ReadonlyArray<ShownPicture>): TextureSize {
    this.#assertUsable()
    this.canvas = presentRoom([size], this.canvas, this.maxTextureSize)
    this.showCalls.push({ size, pictures: [...pictures] })
    return this.canvas
  }

  onLost(listener: () => void): () => void {
    this.#lostListeners.add(listener)
    return () => {
      this.#lostListeners.delete(listener)
    }
  }

  destroy(): void {
    this.destroyedRenderer = true
    for (const id of [...this.textures.keys()]) {
      this.destroyTexture({
        id,
        width: 0,
        height: 0,
        format: TextureFormat.Rgba8,
      })
    }
    this.#lostListeners.clear()
  }

  /** Loses the device as a driver reset would. */
  lose(): void {
    this.lost = true
    for (const listener of [...this.#lostListeners]) listener()
  }

  /** What the program draws over the whole output. */
  #drawn(pass: PassDraw, output: Uint8Array): Uint8Array {
    const { length } = output
    const drawn = new Uint8Array(length)
    switch (pass.program) {
      case RenderProgram.Fill: {
        const colour = pass.uniforms.map((value) => Math.round(value * 255))
        for (let at = 0; at < length; at += CHANNELS) drawn.set(colour, at)
        return drawn
      }
      case RenderProgram.Copy:
      case RenderProgram.Present: {
        const [input] = pass.inputs
        if (input === undefined) throw new Error('Copy needs an input.')
        drawn.set(this.#data(input).subarray(0, length))
        return drawn
      }
      default:
        return output.slice()
    }
  }

  #data(texture: RendererTexture): Uint8Array {
    const data = this.textures.get(texture.id)
    if (data === undefined) throw new Error(`Texture ${texture.id} is gone.`)
    return data
  }

  #assertUsable(): void {
    if (this.lost) throw new Error('The device is lost.')
    if (this.destroyedRenderer) throw new Error('The renderer is destroyed.')
  }
}

/** A factory that hands out fake renderers, one per call, until told to fail. */
export class FakeRendererFactory implements RendererFactory {
  readonly made: FakeRenderer[] = []
  /** How many more renderers it can make; undefined for no limit. */
  remaining: number | undefined

  constructor(
    readonly kind: RenderEngineKind,
    remaining?: number,
  ) {
    this.remaining = remaining
  }

  /** Whether each renderer made was given the page's canvas, in order. */
  readonly onPage: boolean[] = []

  async create(canvas?: CanvasSource): Promise<Renderer | undefined> {
    if (this.remaining !== undefined) {
      if (this.remaining <= 0) return undefined
      this.remaining -= 1
    }
    this.onPage.push((await canvas?.()) !== undefined)
    const renderer = new FakeRenderer(this.kind)
    this.made.push(renderer)
    return renderer
  }

  get last(): FakeRenderer {
    const renderer = this.made.at(-1)
    if (renderer === undefined) throw new Error('No renderer made yet.')
    return renderer
  }
}

export function solidPixels(
  size: TextureSize,
  rgba: readonly [number, number, number, number],
): Pixels {
  const data = new Uint8Array(size.width * size.height * CHANNELS)
  for (let at = 0; at < data.length; at += CHANNELS) data.set(rgba, at)
  return { width: size.width, height: size.height, data }
}
