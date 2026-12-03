import {
  BYTES_PER_PIXEL,
  TEXTURE_MEMORY_LIMIT_BYTES,
} from '@/features/render-engine/render-engine-limits'
import { TextureMemoryError } from '@/features/render-engine/render-engine-errors'
import { TextureFormat } from '@/features/render-engine/renderer'
import type {
  Renderer,
  RendererTexture,
  TextureSize,
} from '@/features/render-engine/renderer'

export type TextureAllocator = Pick<
  Renderer,
  'createTexture' | 'destroyTexture'
>

/** What the pool asks to give textures back when it is full: the render cache. */
export interface TextureEvictor {
  /** Gives back the least recently used picture it may free; false when it has none. */
  evictLeastRecent(): boolean
}

/** A float texture holds four bytes for every one an 8-bit texture holds. */
const FLOAT_BYTES_PER_PIXEL = BYTES_PER_PIXEL * 4

export function textureBytes(
  size: TextureSize,
  format: TextureFormat = TextureFormat.Rgba8,
): number {
  const perPixel =
    format === TextureFormat.Rgba8 ? BYTES_PER_PIXEL : FLOAT_BYTES_PER_PIXEL
  return size.width * size.height * perPixel
}

/**
 * Every texture an engine has, counted against the memory limit (decision
 * 17). A released texture waits to be reused by a picture of the same size
 * and format.
 * Before going over the limit the pool destroys waiting textures, oldest
 * first, then asks the cache to free its least recently used pictures, and
 * refuses only when nothing more can be freed.
 */
export class TexturePool {
  #used = 0
  readonly #live = new Set<RendererTexture>()
  /** Released textures, oldest first. */
  readonly #idle: RendererTexture[] = []
  #evictor: TextureEvictor | undefined

  constructor(
    private readonly allocator: TextureAllocator,
    readonly limitBytes: number = TEXTURE_MEMORY_LIMIT_BYTES,
  ) {}

  get usedBytes(): number {
    return this.#used
  }

  setEvictor(evictor: TextureEvictor): void {
    this.#evictor = evictor
  }

  acquire(
    size: TextureSize,
    format: TextureFormat = TextureFormat.Rgba8,
  ): RendererTexture {
    return this.#takeIdle(size, format) ?? this.#create(size, format)
  }

  release(texture: RendererTexture): void {
    if (!this.#live.has(texture) || this.#idle.includes(texture)) return
    this.#idle.push(texture)
  }

  destroyAll(): void {
    for (const texture of this.#live) this.allocator.destroyTexture(texture)
    this.#live.clear()
    this.#idle.length = 0
    this.#used = 0
  }

  #takeIdle(
    size: TextureSize,
    format: TextureFormat,
  ): RendererTexture | undefined {
    const at = this.#idle.findIndex(
      (texture) =>
        texture.width === size.width &&
        texture.height === size.height &&
        texture.format === format,
    )
    const [reused] = at === -1 ? [] : this.#idle.splice(at, 1)
    return reused
  }

  #create(size: TextureSize, format: TextureFormat): RendererTexture {
    const bytes = textureBytes(size, format)
    if (bytes > this.limitBytes) {
      throw new TextureMemoryError(
        `A ${size.width} × ${size.height} picture needs ${bytes} bytes of texture memory, more than the limit of ${this.limitBytes}.`,
      )
    }
    const recycled = this.#makeRoom(bytes, size, format)
    if (recycled !== undefined) return recycled
    const texture = this.allocator.createTexture(size, format)
    this.#live.add(texture)
    this.#used += bytes
    return texture
  }

  /**
   * Frees memory until `bytes` more fit, or until the cache frees a picture
   * of the size and format asked for, which is handed back to be used as it
   * is: making a texture again costs far more on some GPUs than reusing one.
   */
  #makeRoom(
    bytes: number,
    size: TextureSize,
    format: TextureFormat,
  ): RendererTexture | undefined {
    while (this.#used + bytes > this.limitBytes) {
      const oldest = this.#idle.shift()
      if (oldest !== undefined) {
        this.#destroy(oldest)
        continue
      }
      if (this.#evictor?.evictLeastRecent() !== true) {
        throw new TextureMemoryError(
          `Rendering needs ${bytes} more bytes of texture memory, and the ${this.limitBytes} bytes allowed are all in use.`,
        )
      }
      const freed = this.#takeIdle(size, format)
      if (freed !== undefined) return freed
    }
    return undefined
  }

  #destroy(texture: RendererTexture): void {
    this.allocator.destroyTexture(texture)
    this.#live.delete(texture)
    this.#used -= textureBytes(texture, texture.format)
  }
}
