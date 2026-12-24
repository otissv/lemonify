import {
  BrowserStartKind,
  paintingVersions,
} from '@/features/pipeline/plan/browser-plan'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type { BrowserVersions } from '@/features/pipeline/plan/browser-versions'
import type {
  PlanBase,
  PlanEngineStep,
} from '@/features/pipeline/plan/plan-steps'
import {
  enginePicture,
  planLutPaths,
  planMaskImagePaths,
  StartPictureKind,
} from '@/features/pipeline/plan/render-request'
import type { LoadedStart } from '@/features/pipeline/plan/render-request'
import { isSharpOpName } from '@/lib/images/sharp/ops'
import type { LeveledPicture } from '@/features/render-engine/pictures/level-picture'
import type { TiledImageSource } from '@/features/render-engine/pictures/tiled-image'
import { canvasPixels } from '@/features/documents/mask-image-loader'
import type { Lut } from '@/features/luts/lut'
import type { MaskPixels } from '@/features/masks/mask-image'
import { testLut } from '@/features/render-engine/testing/test-luts'
import type { ImageNode } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type { Pixels, Renderer } from '@/features/render-engine/renderer'
import {
  drawInRegions,
  testImage,
} from '@/features/render-engine/testing/browser/sharp-reference'
import type { SharpRender } from '@/features/render-engine/testing/sharp-picture'
import type { SharpPicture } from '@/features/render-engine/testing/sharp-picture'

/** The test pictures a render names, each once. */
function picturesOf(
  base: PlanBase,
  steps: ReadonlyArray<PlanEngineStep>,
): Set<string> {
  const names = new Set<string>()
  if (base.kind === 'file') names.add(base.path)
  for (const step of steps) {
    if (step.kind === 'layer' && step.path !== undefined) names.add(step.path)
    if (step.kind === 'embedded-document') {
      for (const name of picturesOf(step.input, step.steps)) names.add(name)
    }
    if (step.kind === 'masked') {
      for (const name of picturesOf(base, step.steps)) names.add(name)
    }
    if (step.kind === 'clipped') {
      for (const name of picturesOf(base, [...step.base, ...step.steps]))
        names.add(name)
    }
  }
  return names
}

/** The steps as the browser draws them, each with the version the plan would give it. */
function browserSteps(
  steps: ReadonlyArray<PlanEngineStep>,
  versions: BrowserVersions,
): BrowserStep[] {
  const drawn: BrowserStep[] = []
  for (const [index, step] of steps.entries()) {
    const stepId = `step-${index}`
    if (step.kind === 'layer') {
      const version = versions.layers['pixel-layer']
      const strokes = paintingVersions(step.painting ?? [], versions)
      if (version === undefined || strokes === undefined) {
        throw new Error(`The browser does not draw ${stepId}.`)
      }
      drawn.push({ stepId, step, version, strokes })
      continue
    }
    if (step.kind === 'embedded-document') {
      const version = versions.pictures['embedded-document']
      if (version === undefined) throw new Error('No picture version.')
      drawn.push({
        stepId,
        step,
        version,
        inner: browserSteps(step.steps, versions),
      })
      continue
    }
    if (step.kind === 'scale') {
      const version = versions.aiStandIn
      if (version === undefined) throw new Error('No stand-in version.')
      drawn.push({ stepId, step, version })
      continue
    }
    if (step.kind === 'masked') {
      const version = versions.stepMask
      if (version === undefined || version.accepts?.(step) === false) {
        throw new Error(`The browser does not draw the mask of ${stepId}.`)
      }
      drawn.push({
        stepId,
        step,
        version,
        inner: browserSteps(step.steps, versions),
      })
      continue
    }
    if (step.kind === 'clipped') {
      const version = versions.clip
      if (version === undefined || version.accepts?.(step) === false) {
        throw new Error(`The browser does not draw the clip of ${stepId}.`)
      }
      drawn.push({
        stepId,
        step,
        version,
        base: browserSteps(step.base, versions),
        inner: browserSteps(step.steps, versions),
      })
      continue
    }
    if (step.kind === 'lut') {
      const version = versions.lut
      if (version === undefined) throw new Error('No LUT version.')
      drawn.push({ stepId, step, version })
      continue
    }
    if (step.kind === 'recipe') {
      const version = versions.recipe
      if (version === undefined || version.accepts?.(step) === false) {
        throw new Error('The browser does not draw this recipe.')
      }
      drawn.push({ stepId, step, version })
      continue
    }
    if (step.kind === 'mask') {
      const version = versions.maskLayer
      if (version === undefined || version.accepts?.(step) === false) {
        throw new Error(`The browser does not draw the mask of ${stepId}.`)
      }
      drawn.push({ stepId, step, version })
      continue
    }
    if (step.kind === PipelineStepKind.Sharp) {
      const version = isSharpOpName(step.op)
        ? versions.sharp[step.op]
        : undefined
      if (version === undefined || version.accepts?.(step) === false) {
        throw new Error(
          `The browser does not draw ${step.op} with these options.`,
        )
      }
      drawn.push({ stepId, step, version })
    }
  }
  return drawn
}

/** The steps the server draws for `sharpRender` as the browser plans them, at any level, and the one tile of each test picture they read, with its pixels. */
export interface RenderPicture {
  picture: LeveledPicture
  tiles: ImageNode[]
}

export async function renderPicture(
  render: SharpRender,
  versions: BrowserVersions = BROWSER_VERSIONS,
): Promise<RenderPicture> {
  const images = new Map<string, TiledImageSource>()
  const tiles: ImageNode[] = []
  for (const name of picturesOf(render.input, render.steps)) {
    const image = await testImage(name as SharpPicture)
    images.set(name, { key: name, size: image.picture.size })
    tiles.push(image.tile)
  }
  const plan: BrowserRenderPlan = {
    start:
      render.input.kind === 'canvas'
        ? { kind: BrowserStartKind.Canvas, canvas: render.input.canvas }
        : { kind: BrowserStartKind.Image, path: render.input.path },
    steps: browserSteps(render.steps, versions),
    pending: [],
    standIns: [],
    waitingLayerIds: [],
    depthSteps: [],
    skipped: [],
  }
  const startImage =
    render.input.kind === 'file' ? images.get(render.input.path) : undefined
  const start: LoadedStart =
    startImage === undefined
      ? { kind: StartPictureKind.Canvas }
      : { kind: StartPictureKind.Image, image: startImage }
  const maskImages = new Map<string, MaskPixels>()
  for (const path of planMaskImagePaths(plan)) {
    const { tile } = await testImage(path as SharpPicture)
    if (tile.source?.kind !== PixelSourceKind.Bitmap) {
      throw new Error(`The test picture ${path} has no bitmap to read.`)
    }
    const { bitmap } = tile.source
    maskImages.set(path, {
      width: bitmap.width,
      height: bitmap.height,
      data: new Uint8Array(canvasPixels(bitmap).buffer),
    })
  }
  const luts = new Map<string, Lut>()
  for (const name of planLutPaths(plan)) luts.set(name, testLut(name))
  return {
    picture: enginePicture(plan, start, images, maskImages, luts),
    tiles,
  }
}

/**
 * Draws on the engine the steps the server draws for `sharpRender`, as the
 * canvas draws a plan: each test picture as its one tile, the picture at
 * `level`, region by region. Closes the tiles' bitmaps.
 */
export async function drawRender(
  renderer: Renderer,
  render: SharpRender,
  level: number,
  side: number,
  versions: BrowserVersions = BROWSER_VERSIONS,
): Promise<Pixels> {
  const { picture, tiles } = await renderPicture(render, versions)
  return drawInRegions(renderer, picture.at(level), tiles, side)
}
