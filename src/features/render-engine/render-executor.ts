import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import type { RenderCache } from '@/features/render-engine/render-cache'
import {
  RenderNodeKind,
  planPasses,
} from '@/features/render-engine/render-graph'
import type {
  ImageNode,
  PassNode,
  RenderNode,
  RenderRequest,
} from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type {
  PixelSource,
  Renderer,
  RendererTexture,
  TextureSize,
} from '@/features/render-engine/renderer'
import {
  checkPixels,
  checkTextureSize,
} from '@/features/render-engine/texture-size'
import type { TexturePool } from '@/features/render-engine/texture-pool'

export interface RenderResources {
  renderer: Renderer
  pool: TexturePool
  cache: RenderCache
}

/** One pin per read still to come, so a picture of this render can be freed as soon as nothing left reads it. */
class ReadPins {
  readonly #pins = new Map<string, Array<() => void>>()

  constructor(private readonly cache: RenderCache) {}

  add(key: string): void {
    const pins = this.#pins.get(key) ?? []
    pins.push(this.cache.pin([key]))
    this.#pins.set(key, pins)
  }

  readDone(key: string): void {
    this.#pins.get(key)?.pop()?.()
  }

  releaseAll(): void {
    for (const pins of this.#pins.values()) {
      for (const unpin of pins) unpin()
    }
    this.#pins.clear()
  }
}

function sourceSize(source: PixelSource): TextureSize {
  if (source.kind === PixelSourceKind.Pixels) {
    checkPixels(source.pixels)
    return { width: source.pixels.width, height: source.pixels.height }
  }
  return { width: source.bitmap.width, height: source.bitmap.height }
}

/** Takes a texture, draws into it and keeps it by key, handing it back if drawing fails. */
function drawInto(
  key: string,
  size: TextureSize,
  resources: RenderResources,
  draw: (texture: RendererTexture) => void,
): void {
  checkTextureSize(size, resources.renderer.maxTextureSize)
  const texture = resources.pool.acquire(size)
  try {
    draw(texture)
  } catch (error) {
    resources.pool.release(texture)
    throw error
  }
  resources.cache.put(key, texture)
}

function drawImage(node: ImageNode, resources: RenderResources): void {
  drawInto(node.key, sourceSize(node.source), resources, (texture) => {
    resources.renderer.upload(texture, node.source)
  })
}

function drawPass(node: PassNode, resources: RenderResources): void {
  const inputs = node.inputs.map((key) => {
    const texture = resources.cache.get(key)
    if (texture === undefined) {
      throw new RenderPlanError(
        `"${node.key}" reads "${key}", which is not rendered.`,
      )
    }
    return texture
  })
  drawInto(node.key, node, resources, (output) => {
    resources.renderer.runPass({
      program: node.program,
      inputs,
      uniforms: node.uniforms,
      output,
    })
  })
}

function pinReads(
  plan: ReadonlyArray<RenderNode>,
  target: string,
  pins: ReadPins,
): void {
  pins.add(target)
  for (const node of plan) {
    if (node.kind !== RenderNodeKind.Pass) continue
    for (const input of node.inputs) pins.add(input)
  }
}

/**
 * Draws what the target needs that is not cached, on whichever engine the
 * resources belong to, keeping every picture it draws by its key. A picture
 * stays pinned while a pass still to run reads it; after that it may be
 * freed for room. Returns the target's texture, which stays in the cache.
 */
export function executeRender(
  request: RenderRequest,
  resources: RenderResources,
): RendererTexture {
  const plan = planPasses(request, (key) => resources.cache.has(key))
  const pins = new ReadPins(resources.cache)
  pinReads(plan, request.target, pins)
  try {
    for (const node of plan) {
      if (node.kind === RenderNodeKind.Image) {
        drawImage(node, resources)
        continue
      }
      drawPass(node, resources)
      for (const input of node.inputs) pins.readDone(input)
    }
    const target = resources.cache.get(request.target)
    if (target === undefined) {
      throw new RenderPlanError(`"${request.target}" was not rendered.`)
    }
    return target
  } finally {
    pins.releaseAll()
  }
}
