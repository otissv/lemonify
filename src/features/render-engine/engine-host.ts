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
} from '@/features/render-engine/renderer'
import { TexturePool } from '@/features/render-engine/texture-pool'

export interface EngineHostOptions {
  /** The engines to try, in order (decision 1). */
  factories: ReadonlyArray<RendererFactory>
  onStatus: (status: EngineStatus) => void
  textureMemoryLimit?: number
}

/** Closes the frames presented before a render failed, once each is made. */
async function closeFrames(
  presented: ReadonlyArray<readonly [string, Promise<ImageBitmap>]>,
): Promise<void> {
  const settled = await Promise.allSettled(presented.map(([, frame]) => frame))
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') outcome.value.close()
  }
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

  /**
   * Renders the request's targets and hands each over as a frame drawn on the
   * engine's canvas, by key. Every target is presented in one go, before
   * anything else can draw and free one, and the frames are awaited after.
   */
  async render(
    request: RenderRequest,
  ): Promise<ReadonlyMap<string, ImageBitmap>> {
    const running = await this.#current()
    const presented: Array<readonly [string, Promise<ImageBitmap>]> = []
    try {
      for (const [key, texture] of executeRender(request, running)) {
        presented.push([key, running.renderer.present(texture)])
      }
    } catch (error) {
      await closeFrames(presented)
      throw this.#lostOr(running, error)
    }
    return this.#framesOf(running, presented)
  }

  async #framesOf(
    running: Running,
    presented: ReadonlyArray<readonly [string, Promise<ImageBitmap>]>,
  ): Promise<ReadonlyMap<string, ImageBitmap>> {
    const settled = await Promise.allSettled(
      presented.map(([, frame]) => frame),
    )
    const frames = new Map<string, ImageBitmap>()
    for (const [index, outcome] of settled.entries()) {
      const key = presented[index]?.[0]
      if (outcome.status === 'fulfilled' && key !== undefined)
        frames.set(key, outcome.value)
    }
    const failure = settled.find((outcome) => outcome.status === 'rejected')
    if (failure === undefined) return frames
    for (const frame of frames.values()) frame.close()
    throw this.#lostOr(running, failure.reason)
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
