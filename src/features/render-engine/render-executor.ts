import {
  UnsentNodesError,
  RenderPlanError,
} from '@/features/render-engine/render-engine-errors'
import { ChangePictures } from '@/features/render-engine/change-pictures'
import { KeptDabs } from '@/features/render-engine/kept-dabs'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import { PROGRAM_LAYOUTS } from '@/features/render-engine/programs'
import { RenderCache } from '@/features/render-engine/render-cache'
import {
  RenderNodeKind,
  planPasses,
  readsOf,
} from '@/features/render-engine/render-graph'
import type {
  ImageNode,
  LaidNode,
  MosaicNode,
  PassNode,
  RenderNode,
  RenderRequest,
  StrokesNode,
} from '@/features/render-engine/render-graph'
import {
  PixelSourceKind,
  TextureFormat,
} from '@/features/render-engine/renderer'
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
import { drawLaid } from '@/features/render-engine/laid-stroke'
import { drawStrokes } from '@/features/render-engine/stroke-drawing'
import { TexturePool } from '@/features/render-engine/texture-pool'

export interface RenderResources {
  renderer: Renderer
  pool: TexturePool
  cache: RenderCache
  /** The dabs of the strokes being drawn, kept between their changes (decision 40). */
  dabs: KeptDabs
  /** The pictures of the latest change of each stroke being drawn, freed once the next is drawn. */
  changes: ChangePictures
}

/** A renderer's textures: the pool, with `textureMemoryLimit` bytes when given, the cache that frees its pictures for room, and the dabs kept of the strokes being drawn. */
export function createRenderResources(
  renderer: Renderer,
  textureMemoryLimit?: number,
): RenderResources {
  const pool = new TexturePool(renderer, textureMemoryLimit)
  const cache = new RenderCache(pool)
  pool.setEvictor(cache)
  return {
    renderer,
    pool,
    cache,
    dabs: new KeptDabs(),
    changes: new ChangePictures(),
  }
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
  format: TextureFormat = TextureFormat.Rgba8,
): void {
  checkTextureSize(size, resources.renderer.maxTextureSize)
  const texture = resources.pool.acquire(size, format)
  try {
    draw(texture)
  } catch (error) {
    resources.pool.release(texture)
    throw error
  }
  resources.cache.put(key, texture)
}

function drawImage(
  node: ImageNode,
  source: PixelSource,
  resources: RenderResources,
): void {
  drawInto(node.key, sourceSize(source), resources, (texture) => {
    resources.renderer.upload(texture, source)
  })
}

/** The plan with each laid stroke sent without its first settled dabs given them back from the ones kept of its series (decision 43), or without its stroke when they are not kept, for it to be asked for whole. */
function filledIn(
  plan: ReadonlyArray<RenderNode>,
  dabs: KeptDabs,
): RenderNode[] {
  return plan.map((node) => {
    if (node.kind !== RenderNodeKind.Laid || node.heldDabs === undefined) {
      return node
    }
    const { heldDabs, draw, ...rest } = node
    const whole =
      draw === undefined ? undefined : dabs.filled(node.series, draw, heldDabs)
    return whole === undefined ? rest : { ...rest, draw: whole }
  })
}

function isUnsent(node: RenderNode): boolean {
  if (node.kind === RenderNodeKind.Image) return node.source === undefined
  if (node.kind === RenderNodeKind.Strokes) return node.draws === undefined
  if (node.kind === RenderNodeKind.Laid) return node.draw === undefined
  return false
}

/** Refuses, naming them, the images the plan needs that came without pixels and the strokes that came without their draws, before anything is drawn. */
function checkSent(plan: ReadonlyArray<RenderNode>): void {
  const missing: string[] = []
  for (const node of plan) {
    if (isUnsent(node)) missing.push(node.key)
  }
  if (missing.length > 0) throw new UnsentNodesError(missing)
}

function readTexture(
  reader: string,
  key: string,
  resources: RenderResources,
): RendererTexture {
  const texture = resources.cache.get(key)
  if (texture === undefined) {
    throw new RenderPlanError(
      `"${reader}" reads "${key}", which is not rendered.`,
    )
  }
  return texture
}

function drawMosaic(node: MosaicNode, resources: RenderResources): void {
  const pieces = node.pieces.map((piece) => {
    const from = readTexture(node.key, piece.input, resources)
    const { region } = piece
    if (
      region.left + region.width > from.width ||
      region.top + region.height > from.height
    ) {
      throw new RenderPlanError(
        `A piece of "${node.key}" reaches past "${piece.input}".`,
      )
    }
    return { from, piece }
  })
  drawInto(node.key, node, resources, (output) => {
    for (const { from, piece } of pieces) {
      resources.renderer.copyRegion(from, piece.region, output, piece.at)
    }
  })
}

function drawPass(node: PassNode, resources: RenderResources): void {
  const inputs = node.inputs.map((key) => readTexture(node.key, key, resources))
  const { float } = PROGRAM_LAYOUTS[node.program]
  drawInto(
    node.key,
    node,
    resources,
    (output) => {
      resources.renderer.runPass({
        program: node.program,
        inputs,
        uniforms: node.uniforms,
        output,
      })
    },
    float === true ? TextureFormat.Rgba32Float : TextureFormat.Rgba8,
  )
}

function drawStrokesNode(node: StrokesNode, resources: RenderResources): void {
  const input = readTexture(node.key, node.input, resources)
  drawInto(
    node.key,
    node,
    resources,
    (output) => {
      drawStrokes(node, input, output, resources.renderer, resources.pool)
    },
    node.unrounded === true ? TextureFormat.Rgba32Float : TextureFormat.Rgba8,
  )
}

function drawLaidNode(node: LaidNode, resources: RenderResources): void {
  const input = readTexture(node.key, node.input, resources)
  const keeping = {
    kept: resources.dabs,
    cache: resources.cache,
    key: nodeKey(node.key, 'dabs'),
  }
  drawInto(node.key, node, resources, (output) => {
    drawLaid(node, input, output, keeping, resources.renderer, resources.pool)
  })
}

function pinReads(
  plan: ReadonlyArray<RenderNode>,
  targets: ReadonlyArray<string>,
  pins: ReadPins,
): void {
  for (const target of targets) pins.add(target)
  for (const node of plan) {
    for (const input of readsOf(node)) pins.add(input)
  }
}

/**
 * Draws what the targets need that is not cached, on whichever engine the
 * resources belong to, keeping every picture it draws by its key. A picture
 * stays pinned while a pass still to run reads it, and every target until
 * all are drawn; after that it may be freed for room. An image or strokes it
 * needs but does not keep must come with their pixels or draws, or nothing is
 * drawn and the ones missing are named. Once all is drawn, the pictures the
 * change before of a stroke being drawn left are freed (`ChangePictures`). Returns each target's texture by its key, which
 * stays in the cache; whoever uses them does so before anything else is
 * drawn.
 */
export function executeRender(
  request: RenderRequest,
  resources: RenderResources,
): ReadonlyMap<string, RendererTexture> {
  const plan = filledIn(
    planPasses(request, (key) => resources.cache.has(key)),
    resources.dabs,
  )
  checkSent(plan)
  const pins = new ReadPins(resources.cache)
  pinReads(plan, request.targets, pins)
  try {
    for (const node of plan) {
      if (node.kind === RenderNodeKind.Image) {
        if (node.source !== undefined) drawImage(node, node.source, resources)
        continue
      }
      if (node.kind === RenderNodeKind.Mosaic) drawMosaic(node, resources)
      else if (node.kind === RenderNodeKind.Strokes)
        drawStrokesNode(node, resources)
      else if (node.kind === RenderNodeKind.Laid) drawLaidNode(node, resources)
      else drawPass(node, resources)
      for (const input of readsOf(node)) pins.readDone(input)
    }
    const targets = new Map<string, RendererTexture>()
    for (const key of request.targets) {
      const texture = resources.cache.get(key)
      if (texture === undefined) {
        throw new RenderPlanError(`"${key}" was not rendered.`)
      }
      targets.set(key, texture)
    }
    resources.changes.drawn(request, resources.cache)
    return targets
  } finally {
    pins.releaseAll()
  }
}
