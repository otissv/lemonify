import type { RendererTexture } from '@/features/render-engine/renderer'
import type {
  TextureEvictor,
  TexturePool,
} from '@/features/render-engine/texture-pool'

/**
 * The pictures rendered so far, by plan key: equal keys mean equal pixels,
 * so a picture is drawn once and reused until it is freed. Kept in order of
 * use, so the least recently used picture is freed first (decision 17), and
 * a pinned picture, which a render still reads, is never freed.
 */
export class RenderCache implements TextureEvictor {
  /** Least recently used first. */
  readonly #entries = new Map<string, RendererTexture>()
  readonly #pins = new Map<string, number>()

  constructor(private readonly pool: TexturePool) {}

  has(key: string): boolean {
    return this.#entries.has(key)
  }

  get(key: string): RendererTexture | undefined {
    const texture = this.#entries.get(key)
    if (texture === undefined) return undefined
    this.#entries.delete(key)
    this.#entries.set(key, texture)
    return texture
  }

  put(key: string, texture: RendererTexture): void {
    const previous = this.#entries.get(key)
    if (previous !== undefined && previous !== texture)
      this.pool.release(previous)
    this.#entries.delete(key)
    this.#entries.set(key, texture)
  }

  /** Takes a picture out of the cache to be drawn on again, handing it to the caller rather than the pool; nothing when it is absent or a render still reads it. */
  take(key: string): RendererTexture | undefined {
    const texture = this.#entries.get(key)
    if (texture === undefined || this.#pins.has(key)) return undefined
    this.#entries.delete(key)
    return texture
  }

  /** Frees a picture no one will ask for again, unless a render still reads it. */
  free(key: string): void {
    const texture = this.take(key)
    if (texture !== undefined) this.pool.release(texture)
  }

  /** Keeps these pictures until the returned function is called; calling it again does nothing. */
  pin(keys: Iterable<string>): () => void {
    const pinned = [...keys]
    for (const key of pinned)
      this.#pins.set(key, (this.#pins.get(key) ?? 0) + 1)
    let released = false
    return () => {
      if (released) return
      released = true
      for (const key of pinned) this.#unpin(key)
    }
  }

  evictLeastRecent(): boolean {
    for (const [key, texture] of this.#entries) {
      if (this.#pins.has(key)) continue
      this.#entries.delete(key)
      this.pool.release(texture)
      return true
    }
    return false
  }

  clear(): void {
    for (const texture of this.#entries.values()) this.pool.release(texture)
    this.#entries.clear()
    this.#pins.clear()
  }

  #unpin(key: string): void {
    const count = this.#pins.get(key) ?? 0
    if (count <= 1) {
      this.#pins.delete(key)
      return
    }
    this.#pins.set(key, count - 1)
  }
}
