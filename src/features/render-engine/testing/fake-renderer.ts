import { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { RenderProgram } from '@/features/render-engine/programs'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type {
  PassDraw,
  PixelSource,
  Pixels,
  Renderer,
  RendererFactory,
  RendererTexture,
  TextureSize,
} from '@/features/render-engine/renderer'
import { checkTextureSize } from '@/features/render-engine/texture-size'

const CHANNELS = 4

/**
 * A renderer that draws on the CPU, so the core can be tested without a GPU.
 * It draws every program the way the shaders do and counts what it makes and
 * frees, so a test can tell that nothing is left behind.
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

  createTexture(size: TextureSize): RendererTexture {
    this.#assertUsable()
    checkTextureSize(size, this.maxTextureSize)
    const id = this.#nextId
    this.#nextId += 1
    this.textures.set(id, new Uint8Array(size.width * size.height * CHANNELS))
    this.created += 1
    return { id, width: size.width, height: size.height }
  }

  destroyTexture(texture: RendererTexture): void {
    if (!this.textures.delete(texture.id)) return
    this.destroyed += 1
  }

  upload(texture: RendererTexture, source: PixelSource): void {
    this.#assertUsable()
    if (source.kind === PixelSourceKind.Bitmap) {
      throw new Error('The fake renderer cannot decode an ImageBitmap.')
    }
    this.#data(texture).set(source.pixels.data)
  }

  runPass(pass: PassDraw): void {
    this.#assertUsable()
    this.passes.push(pass)
    const output = this.#data(pass.output)
    switch (pass.program) {
      case RenderProgram.Fill: {
        const colour = pass.uniforms.map((value) => Math.round(value * 255))
        for (let at = 0; at < output.length; at += CHANNELS) {
          output.set(colour, at)
        }
        return
      }
      case RenderProgram.Copy:
      case RenderProgram.Present: {
        const [input] = pass.inputs
        if (input === undefined) throw new Error('Copy needs an input.')
        output.set(this.#data(input).subarray(0, output.length))
        return
      }
    }
  }

  async readPixels(texture: RendererTexture): Promise<Pixels> {
    this.#assertUsable()
    return {
      width: texture.width,
      height: texture.height,
      data: this.#data(texture).slice(),
    }
  }

  present(_texture: RendererTexture): ImageBitmap {
    throw new Error('The fake renderer has no canvas to present on.')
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
      this.destroyTexture({ id, width: 0, height: 0 })
    }
    this.#lostListeners.clear()
  }

  /** Loses the device as a driver reset would. */
  lose(): void {
    this.lost = true
    for (const listener of [...this.#lostListeners]) listener()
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

  async create(): Promise<Renderer | undefined> {
    if (this.remaining !== undefined) {
      if (this.remaining <= 0) return undefined
      this.remaining -= 1
    }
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
