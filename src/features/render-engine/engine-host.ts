import { EngineStatus } from '@/features/render-engine/engine-kind'
import type { RenderEngineKind } from '@/features/render-engine/engine-kind'
import { RenderProgram } from '@/features/render-engine/programs'
import { ENGINE_LOSS_LIMIT } from '@/features/render-engine/render-engine-limits'
import {
  EngineLostError,
  EngineUnavailableError,
  RenderPlanError,
  TextureSizeError,
} from '@/features/render-engine/render-engine-errors'
import {
  createRenderResources,
  executeRender,
} from '@/features/render-engine/render-executor'
import type { RenderResources } from '@/features/render-engine/render-executor'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import type {
  CanvasSource,
  Pixels,
  Renderer,
  RendererFactory,
  RendererTexture,
  ShownPicture,
  TextureSize,
} from '@/features/render-engine/renderer'
import type { Surface } from '@/features/render-engine/surface'

export interface EngineHostOptions {
  /** The engines to try, in order (decision 1). */
  factories: ReadonlyArray<RendererFactory>
  onStatus: (status: EngineStatus) => void
  textureMemoryLimit?: number
  /** Gives a canvas of the page for an engine to draw on, a new one for each engine started; without it nothing is shown on the page (`show`). */
  pageCanvas?: CanvasSource
  /** Told how big the canvas on the page is, whenever showing a surface on it finds it another size. */
  onSurfaceCanvas?: (size: TextureSize) => void
}

/** How long the two parts of a render took, in milliseconds: giving the GPU its passes, and presenting the targets, which waits for the GPU and reads the frames back. */
export interface HostTiming {
  drawMs: number
  presentMs: number
}

/** What the canvas on the page shows, and the way to let its pictures go. */
interface Shown {
  surface: Surface
  unpin: () => void
}

/** One running renderer with its textures. */
interface Running extends RenderResources {
  stopListening: () => void
  lost: boolean
  /** Whether the renderer draws on a canvas of the page. */
  onPage: boolean
  shown?: Shown
  /** The size of the canvas on the page as last told. */
  canvas?: TextureSize
}

/** Nothing: a surface with no pictures, which clears the canvas. */
const NOTHING: TextureSize = { width: 1, height: 1 }

async function tryCreate(
  factory: RendererFactory,
  canvas: CanvasSource,
): Promise<Renderer | undefined> {
  try {
    return await factory.create(canvas)
  } catch {
    return undefined
  }
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0)
  })
}

function closeFrames(frames: ReadonlyArray<ImageBitmap>): void {
  for (const frame of frames) frame.close()
}

/**
 * Runs the browser engine of one tab: picks WebGPU, else WebGL 2, else
 * leaves the canvas to the server previews (decisions 1 and 13). A lost
 * device or context is made again on the same engine; when it cannot be, or
 * the engine has been lost too often, the next engine is tried, and the
 * server previews when none is left. Pictures do not survive a loss: they
 * are rendered again when asked for.
 *
 * An engine given a canvas of the page shows pictures on it without reading
 * them back (`show`, decision 41 of the browser preview to-do). That canvas
 * is the one presents are read from, so what it shows is drawn on it again
 * after each present, in the same task, and the page only ever sees the
 * surface.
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
   * anything else can draw and free one, so the canvas is read back once for
   * them all, and the frames are awaited after. What the canvas shows on the
   * page is drawn on it again before anything else can happen. `timed` is
   * told how long the render took, once it is done.
   */
  async render(
    request: RenderRequest,
    timed?: (timing: HostTiming) => void,
  ): Promise<ReadonlyMap<string, ImageBitmap>> {
    const running = await this.#current()
    let keys: string[]
    let frames: ImageBitmap[]
    const began = performance.now()
    let drawn = began
    try {
      const textures = executeRender(request, running)
      keys = [...textures.keys()]
      drawn = performance.now()
      frames = await this.#presented(running, [...textures.values()])
    } catch (error) {
      throw this.#lostOr(running, error)
    }
    timed?.({ drawMs: drawn - began, presentMs: performance.now() - drawn })
    const byKey = new Map<string, ImageBitmap>()
    for (const [index, key] of keys.entries()) {
      const frame = frames[index]
      if (frame !== undefined) byKey.set(key, frame)
    }
    return byKey
  }

  /**
   * Renders what the surface's pictures need that is not kept, and shows
   * the surface on the engine's canvas on the page, reading nothing back.
   * The request's targets are the pictures to render; a picture of the
   * surface it does not name is one the surface shown before has, which is
   * kept for as long as a surface shows it. Gives false, with nothing
   * rendered or shown, when the engine's canvas is not on the page, and
   * false with the canvas cleared when the surface is bigger than the GPU
   * holds. `timed` is told how long it took, when it showed.
   */
  async show(
    request: RenderRequest,
    surface: Surface,
    timed?: (timing: HostTiming) => void,
  ): Promise<boolean> {
    const running = await this.#current()
    if (!running.onPage) return false
    const began = performance.now()
    let drawn = began
    let shown: boolean
    try {
      executeRender(request, running)
      drawn = performance.now()
      this.#picturesOf(running, surface)
      const unpin = running.cache.pin(surface.places.map(({ key }) => key))
      running.shown?.unpin()
      running.shown = { surface, unpin }
      shown = this.#redraw(running)
    } catch (error) {
      throw this.#lostOr(running, error)
    }
    if (shown) {
      timed?.({ drawMs: drawn - began, presentMs: performance.now() - drawn })
    }
    return shown
  }

  /** Shows nothing on the page's canvas any more, and lets the pictures it showed go. */
  hide(): void {
    const running = this.#running
    if (running?.shown === undefined || running.lost) return
    this.#letGo(running)
    running.renderer.show(NOTHING, [])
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

  /** Presents the textures and, the canvas read, draws what it shows on the page on it again; the frames are freed if that fails. */
  async #presented(
    running: Running,
    textures: ReadonlyArray<RendererTexture>,
  ): Promise<ImageBitmap[]> {
    const presented = running.renderer.present(textures)
    let failure: { reason: unknown } | undefined
    try {
      this.#redraw(running)
    } catch (reason) {
      failure = { reason }
    }
    const frames = await presented
    if (failure === undefined) return frames
    closeFrames(frames)
    throw failure.reason
  }

  /** The surface's pictures as the engine keeps them; a RenderPlanError for one it has not rendered. */
  #picturesOf(running: Running, surface: Surface): ShownPicture[] {
    return surface.places.map(({ key, left, top }) => {
      const texture = running.cache.get(key)
      if (texture === undefined) {
        throw new RenderPlanError(
          `The surface shows "${key}", which has not been rendered.`,
        )
      }
      return { texture, left, top }
    })
  }

  #letGo(running: Running): void {
    running.shown?.unpin()
    delete running.shown
  }

  /** Draws what the page's canvas shows on it, and says how big the canvas is when that changed. False, with the canvas cleared, when the surface is bigger than the GPU holds; false too when it shows nothing. */
  #redraw(running: Running): boolean {
    const { shown, renderer } = running
    if (shown === undefined) return false
    let canvas: TextureSize
    try {
      const { width, height } = shown.surface
      canvas = renderer.show(
        { width, height },
        this.#picturesOf(running, shown.surface),
      )
    } catch (error) {
      if (!(error instanceof TextureSizeError)) throw error
      this.#letGo(running)
      renderer.show(NOTHING, [])
      return false
    }
    const told = running.canvas
    if (told?.width !== canvas.width || told.height !== canvas.height) {
      running.canvas = canvas
      this.options.onSurfaceCanvas?.(canvas)
    }
    return true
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
      let onPage = false
      const renderer = await tryCreate(factory, async () => {
        const canvas = await this.options.pageCanvas?.()
        onPage = canvas !== undefined
        return canvas
      })
      if (renderer === undefined) continue
      if (this.#stopped) {
        renderer.destroy()
        break
      }
      this.#run(renderer, at, onPage)
      this.options.onStatus(renderer.kind)
      void this.#prepare(renderer)
      return renderer.kind
    }
    if (!this.#stopped) this.options.onStatus(EngineStatus.Server)
    return EngineStatus.Server
  }

  /**
   * Readies every program on a renderer just started, one a task, so
   * renders asked for meanwhile are not held up, and no pass later waits
   * for its shader to be compiled. It stops once the renderer is no longer
   * the one running. A program that cannot be readied is left to the pass
   * that needs it, which fails saying why.
   */
  async #prepare(renderer: Renderer): Promise<void> {
    for (const program of Object.values(RenderProgram)) {
      await nextTask()
      const running = this.#running
      if (running?.renderer !== renderer || running.lost) return
      try {
        renderer.prepare(program)
      } catch {
        return
      }
    }
  }

  #run(renderer: Renderer, index: number, onPage: boolean): void {
    const running: Running = {
      ...createRenderResources(renderer, this.options.textureMemoryLimit),
      lost: false,
      onPage,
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
