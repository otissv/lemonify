import type { Lut } from '@/features/luts/lut'
import type { MaskPixels } from '@/features/masks/mask-coverage'
import type { PictureSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import type { PlanBase } from '@/features/pipeline/plan/plan-steps'
import { thumbnailSize } from '@/features/pipeline/step-thumbnails'
import type { DrawContext } from '@/features/render-engine/browser-version'
import { canvasPicture } from '@/features/render-engine/pictures/fill-picture'
import {
  sharedPicture,
  wholeArea,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  LeveledPicture,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import { resizedPicture } from '@/features/render-engine/pictures/resized-picture'
import { tiledImage } from '@/features/render-engine/pictures/tiled-image'
import type { TiledImageSource } from '@/features/render-engine/pictures/tiled-image'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import type {
  RenderNode,
  RenderRequest,
} from '@/features/render-engine/render-graph'
import type { TextureSize } from '@/features/render-engine/renderer'
import {
  levelForDensity,
  levelGrid,
  tileRegion,
} from '@/lib/images/tile-pyramid'
import type { TileAddress } from '@/lib/images/tile-pyramid'

/** What the picture the engine draws starts from, once the browser knows it. */
export const StartPictureKind = {
  /** The plan's blank canvas, which the engine fills itself. */
  Canvas: 'canvas',
  /** A picture the browser draws from its tiles: an AI result's preview copy or the server's picture. */
  Image: 'image',
} as const

export type LoadedStart =
  | { kind: typeof StartPictureKind.Canvas }
  | { kind: typeof StartPictureKind.Image; image: TiledImageSource }

/** Which part of the picture to draw: the tiles of one level (decision 27 of the browser preview to-do). */
export interface EngineView {
  level: number
  tiles: ReadonlyArray<TileAddress>
}

/** One tile the engine is asked to draw: where it is at its level, and the key of the node that draws it. */
export interface DrawnTile {
  tile: TileAddress
  area: Area
  key: string
}

/** What the engine is asked to draw for a plan, and what each target is. Its images are sent without pixels, which the engine asks for when it does not keep them. */
export interface EngineRender {
  request: RenderRequest
  /** The size of what it shows, in full-size pixels. */
  size: PictureSize
  level: number
  /** The picture's size at that level. */
  drawn: TextureSize
  tiles: ReadonlyArray<DrawnTile>
}

/** The render graph as it is built: every node once, by its key. */
class GraphBuilder {
  readonly #nodes = new Map<string, RenderNode>()

  add(nodes: Iterable<RenderNode>): void {
    for (const node of nodes) {
      if (!this.#nodes.has(node.key)) this.#nodes.set(node.key, node)
    }
  }

  nodes(): RenderNode[] {
    return [...this.#nodes.values()]
  }
}

/** Draws plans as pictures any region of which can be drawn at any level; what a browser version draws with, as `DrawContext`. */
class PlanDrawing {
  constructor(
    private readonly images: ReadonlyMap<string, TiledImageSource>,
    private readonly maskImages: ReadonlyMap<string, MaskPixels>,
    private readonly luts: ReadonlyMap<string, Lut>,
  ) {}

  /** What the step at `index` of `steps` draws with, at `level`. */
  context(
    start: LeveledPicture,
    steps: ReadonlyArray<BrowserStep>,
    index: number,
    level: number,
  ): DrawContext {
    return {
      level,
      image: (path) => tiledImage(this.#image(path)),
      maskImage: (path) => this.#maskImage(path),
      lut: (path) => this.#lut(path),
      picture: (base, inner) => this.picture(this.start(base), inner),
      before: (at) => this.at(start, steps.slice(0, index), at),
    }
  }

  /** A picture drawn from `start` through `steps`, at whatever level it is asked for. */
  picture(
    start: LeveledPicture,
    steps: ReadonlyArray<BrowserStep>,
  ): LeveledPicture {
    return {
      size: this.at(start, steps, 0).size,
      at: (level) => this.at(start, steps, level),
    }
  }

  at(
    start: LeveledPicture,
    steps: ReadonlyArray<BrowserStep>,
    level: number,
  ): LevelPicture {
    let picture = start.at(level)
    for (const [index, step] of steps.entries()) {
      const context = this.context(start, steps, index, level)
      picture = sharedPicture(step.version.draw(step, picture, context))
    }
    return picture
  }

  start(base: PlanBase): LeveledPicture {
    return base.kind === 'canvas'
      ? canvasPicture(base.canvas)
      : tiledImage(this.#image(base.path))
  }

  #maskImage(path: string): MaskPixels {
    const pixels = this.maskImages.get(path)
    if (pixels === undefined) {
      throw new RenderPlanError(`The mask's image at ${path} is not read.`)
    }
    return pixels
  }

  #lut(path: string): Lut {
    const lut = this.luts.get(path)
    if (lut === undefined) {
      throw new RenderPlanError(`The LUT at ${path} is not read.`)
    }
    return lut
  }

  #image(path: string): TiledImageSource {
    const image = this.images.get(path)
    if (image === undefined) {
      throw new RenderPlanError(`The image at ${path} is not known.`)
    }
    return image
  }
}

function startOf(plan: BrowserRenderPlan, start: LoadedStart): LeveledPicture {
  if (plan.start.kind === BrowserStartKind.Canvas) {
    if (start.kind !== StartPictureKind.Canvas) {
      throw new RenderPlanError('The plan starts from a blank canvas.')
    }
    return canvasPicture(plan.start.canvas)
  }
  if (start.kind !== StartPictureKind.Image) {
    throw new RenderPlanError(
      'The plan starts from an image the browser fetches.',
    )
  }
  return tiledImage(start.image)
}

/** The part of the picture at its level a tile covers, or a RenderPlanError for a tile the level does not have. */
function areaOf(drawn: TextureSize, level: number, tile: TileAddress): Area {
  if (tile.level !== level) {
    throw new RenderPlanError(`The view has no tile at level ${tile.level}.`)
  }
  try {
    return tileRegion(levelGrid(drawn), tile.column, tile.row)
  } catch (error) {
    if (error instanceof RangeError) throw new RenderPlanError(error.message)
    throw error
  }
}

/**
 * The picture the browser engine draws for a plan (sections 4 and 5 of the
 * browser preview to-do): the start (a blank canvas, or a picture kept as
 * tiles) and then every browser step on the picture before it, at whatever
 * level it is asked for.
 */
export function enginePicture(
  plan: BrowserRenderPlan,
  start: LoadedStart,
  images: ReadonlyMap<string, TiledImageSource>,
  maskImages: ReadonlyMap<string, MaskPixels>,
  luts: ReadonlyMap<string, Lut>,
): LeveledPicture {
  return new PlanDrawing(images, maskImages, luts).picture(
    startOf(plan, start),
    plan.steps,
  )
}

/**
 * The render graph that draws the view's tiles of the picture at the view's
 * level (decision 27), each tile a target, reading only what that tile needs.
 * A tile whose key is in `kept` is named but not drawn: the screen has it.
 */
export function engineRender(
  leveled: LeveledPicture,
  view: EngineView,
  kept: ReadonlySet<string> = new Set(),
): EngineRender {
  const picture = leveled.at(view.level)
  const graph = new GraphBuilder()
  const tiles: DrawnTile[] = []
  for (const tile of view.tiles) {
    const area = areaOf(picture.drawn, view.level, tile)
    const region = picture.region(area)
    const { key } = region.drawn
    if (!kept.has(key)) graph.add(region.nodes)
    tiles.push({ tile, area, key })
  }
  return {
    request: {
      nodes: graph.nodes(),
      targets: tiles.flatMap(({ key }) => (kept.has(key) ? [] : [key])),
    },
    size: picture.size,
    level: view.level,
    drawn: picture.drawn,
    tiles,
  }
}

/**
 * A step's small picture as the engine draws it (decision 12 of the browser
 * preview to-do): the whole picture drawn at the coarsest level of its
 * pyramid as sharp as `THUMBNAIL_MAX_SIZE` needs, then resized inside it
 * as Sharp's resize does, as one target.
 */
export interface ThumbnailRender {
  request: RenderRequest
  /** The key of the node that draws it: the same key is the same picture. */
  key: string
  /** The size of what it shows, in full-size pixels. */
  size: PictureSize
  /** Its size as drawn: inside `THUMBNAIL_MAX_SIZE`. */
  drawn: TextureSize
}

function sameSize(a: TextureSize, b: TextureSize): boolean {
  return a.width === b.width && a.height === b.height
}

/** The picture made small: drawn at the coarsest level of its pyramid as sharp as `THUMBNAIL_MAX_SIZE` needs, then resized inside it as Sharp's resize does. */
export function thumbnailPicture(leveled: LeveledPicture): LevelPicture {
  const { size } = leveled
  const small = thumbnailSize(size)
  const density = Math.min(small.width / size.width, small.height / size.height)
  const picture = leveled.at(levelForDensity(size, density))
  return sameSize(picture.drawn, small)
    ? picture
    : resizedPicture(picture, small)
}

export function thumbnailRender(leveled: LeveledPicture): ThumbnailRender {
  const picture = thumbnailPicture(leveled)
  const region = picture.region(wholeArea(picture.drawn))
  return {
    request: { nodes: region.nodes, targets: [region.drawn.key] },
    key: region.drawn.key,
    size: leveled.size,
    drawn: picture.drawn,
  }
}

/** One request that draws what every render asks for, each node and target once; undefined when there is nothing to draw. */
export function combinedRequest(
  renders: ReadonlyArray<{ request: RenderRequest }>,
): RenderRequest | undefined {
  const graph = new GraphBuilder()
  const targets = new Set<string>()
  for (const { request } of renders) {
    graph.add(request.nodes)
    for (const target of request.targets) targets.add(target)
  }
  if (targets.size === 0) return undefined
  return { nodes: graph.nodes(), targets: [...targets] }
}

function addImagePaths(
  steps: ReadonlyArray<BrowserStep>,
  paths: Set<string>,
): void {
  for (const { step, base, inner } of steps) {
    if (step.kind === 'layer' && step.path !== undefined) paths.add(step.path)
    if (step.kind === 'embedded-document' && step.input.kind === 'file')
      paths.add(step.input.path)
    addImagePaths(base ?? [], paths)
    addImagePaths(inner ?? [], paths)
  }
}

/** Where the images the plan's browser steps draw from are read, each once, in the order they are drawn. */
export function planImagePaths(plan: BrowserRenderPlan): string[] {
  const paths = new Set<string>()
  addImagePaths(plan.steps, paths)
  return [...paths]
}

function addMaskImagePaths(
  steps: ReadonlyArray<BrowserStep>,
  paths: Set<string>,
): void {
  for (const { step, base, inner } of steps) {
    if (step.kind === 'mask')
      for (const path of Object.values(step.images)) paths.add(path)
    if (step.kind === 'masked')
      for (const path of Object.values(step.mask.images)) paths.add(path)
    addMaskImagePaths(base ?? [], paths)
    addMaskImagePaths(inner ?? [], paths)
  }
}

/** Where the library images the plan's masks read are read, each once, which the browser decodes for the shared mask code (masks decision 23). */
export function planMaskImagePaths(plan: BrowserRenderPlan): string[] {
  const paths = new Set<string>()
  addMaskImagePaths(plan.steps, paths)
  return [...paths]
}

function addLutPaths(
  steps: ReadonlyArray<BrowserStep>,
  paths: Set<string>,
): void {
  for (const { step, base, inner } of steps) {
    if (step.kind === 'lut') paths.add(step.lut)
    if (step.kind === 'recipe')
      for (const held of step.steps)
        if (held.kind === 'lut') paths.add(held.lut)
    addLutPaths(base ?? [], paths)
    addLutPaths(inner ?? [], paths)
  }
}

/** Where the LUTs the plan's browser steps look colours up in are read, each once. */
export function planLutPaths(plan: BrowserRenderPlan): string[] {
  const paths = new Set<string>()
  addLutPaths(plan.steps, paths)
  return [...paths]
}
