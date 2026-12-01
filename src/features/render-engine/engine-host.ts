import { EngineStatus } from '@/features/render-engine/engine-kind'
import type { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { RenderCache } from '@/features/render-engine/render-cache'
import { ENGINE_LOSS_LIMIT } from '@/features/render-engine/render-engine-limits'
import {
  EngineLostError,
  EngineUnavailableError,
  RenderPlanError,
} from '@/features/render-engine/render-engine-errors'
import { executeRender } from '@/features/render-engine/render-executor'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import type {
  Pixels,
  Renderer,
  RendererFactory,
  TextureSize,
} from '@/features/render-engine/renderer'
import { TexturePool } from '@/features/render-engine/texture-pool'

export interface EngineHostOptions {
  /** The engines to try, in order (decision 1). */
  factories: ReadonlyArray<RendererFactory>
  onStatus: (status: EngineStatus) => void
  textureMemoryLimit?: number
}

/** One running renderer with its textures. */
interface Running {
  renderer: Renderer
  pool: TexturePool
  cache: RenderCache
  stopListening: () => void
  lost: boolean
}

async function tryCreate(
  factory: RendererFactory,
): Promise<Renderer | undefined> {
  try {
    return await factory.create()
  } catch {
    return undefined
  }
}

/**
 * Runs the browser engine of one tab: picks WebGPU, else WebGL 2, else
 * leaves the canvas to the server previews (decisions 1 and 13). A lost
 * device or context is made again on the same engine; when it cannot be, or
 * the engine has been lost too often, the next engine is tried, and the
 * server previews when none is left. Pictures do not survive a loss: they
 * are rendered again when asked for.
 */
export class EngineHost {
  #running: Running | undefined
  #starting: Promise<EngineStatus> | undefined
  #stopped = false
  readonly #losses = new Map<RenderEngineKind, number>()

  constructor(private readonly options: EngineHostOptions) {}

  start(): Promise<EngineStatus> {
    this.#starting ??= this.#startFrom(0)
    return this.#starting
  }

  async render(request: RenderRequest): Promise<TextureSize> {
    const running = await this.#current()
    try {
      const texture = executeRender(request, running)
      return { width: texture.width, height: texture.height }
    } catch (error) {
      throw this.#lostOr(running, error)
    }
  }

  async readPixels(key: string): Promise<Pixels> {
    const running = await this.#current()
    const texture = running.cache.get(key)
    if (texture === undefined) {
      throw new RenderPlanError(`No picture has been rendered for "${key}".`)
    }
    const unpin = running.cache.pin([key])
    try {
      return await running.renderer.readPixels(texture)
    } catch (error) {
      throw this.#lostOr(running, error)
    } finally {
      unpin()
    }
  }

  /** The rendered picture of a key, drawn on the engine's canvas and handed over as a frame. */
  async frame(key: string): Promise<ImageBitmap> {
    const running = await this.#current()
    const texture = running.cache.get(key)
    if (texture === undefined) {
      throw new RenderPlanError(`No picture has been rendered for "${key}".`)
    }
    try {
      return running.renderer.present(texture)
    } catch (error) {
      throw this.#lostOr(running, error)
    }
  }

  stop(): void {
    if (this.#stopped) return
    this.#stopped = true
    this.#dispose()
    this.options.onStatus(EngineStatus.Server)
  }

  async #current(): Promise<Running> {
    await this.start()
    if (this.#running === undefined || this.#running.lost) {
      throw new EngineUnavailableError('No browser engine is running.')
    }
    return this.#running
  }

  #lostOr(running: Running, error: unknown): unknown {
    if (!running.lost) return error
    return new EngineLostError('The GPU device was lost while rendering.')
  }

  async #startFrom(index: number): Promise<EngineStatus> {
    this.options.onStatus(EngineStatus.Starting)
    const { factories } = this.options
    for (let at = index; at < factories.length && !this.#stopped; at += 1) {
      const factory = factories[at]
      if (factory === undefined || this.#lostTooOften(factory.kind)) continue
      const renderer = await tryCreate(factory)
      if (renderer === undefined) continue
      if (this.#stopped) {
        renderer.destroy()
        break
      }
      this.#run(renderer, at)
      this.options.onStatus(renderer.kind)
      return renderer.kind
    }
    if (!this.#stopped) this.options.onStatus(EngineStatus.Server)
    return EngineStatus.Server
  }

  #run(renderer: Renderer, index: number): void {
    const pool = new TexturePool(renderer, this.options.textureMemoryLimit)
    const cache = new RenderCache(pool)
    pool.setEvictor(cache)
    const running: Running = {
      renderer,
      pool,
      cache,
      lost: false,
      stopListening: () => undefined,
    }
    running.stopListening = renderer.onLost(() => {
      this.#handleLoss(running, index)
    })
    this.#running = running
  }

  #handleLoss(running: Running, index: number): void {
    if (running.lost || this.#running !== running || this.#stopped) return
    running.lost = true
    const kind = running.renderer.kind
    this.#losses.set(kind, (this.#losses.get(kind) ?? 0) + 1)
    this.#dispose()
    this.#starting = this.#startFrom(index)
  }

  #lostTooOften(kind: RenderEngineKind): boolean {
    return (this.#losses.get(kind) ?? 0) >= ENGINE_LOSS_LIMIT
  }

  #dispose(): void {
    const running = this.#running
    if (running === undefined) return
    this.#running = undefined
    running.stopListening()
    running.cache.clear()
    running.pool.destroyAll()
    running.renderer.destroy()
  }
}
