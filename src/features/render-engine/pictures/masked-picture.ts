import { loadedMasks } from '@/features/masks/mask'
import type { MaskStep } from '@/features/masks/mask'
import { maskCoverage, maskReach } from '@/features/masks/mask-coverage'
import { paintedRegion } from '@/features/render-engine/pictures/mask-regions'
import {
  browserMaskInputs,
  maskReadsName,
} from '@/features/render-engine/pictures/browser-mask-inputs'
import type { MaskImageRead } from '@/features/render-engine/pictures/browser-mask-inputs'
import type { PlanMask } from '@/features/pipeline/plan/plan-steps'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import { clearRegion } from '@/features/render-engine/pictures/fill-picture'
import {
  areaName,
  checkArea,
  levelScale,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderNode } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'

const CHANNELS = 4

/** Whether mask or selection steps need nothing but themselves to be worked out: no library image and no painting, in the masks loaded in them too. */
export function stepsReadOnlyThemselves(
  steps: ReadonlyArray<MaskStep>,
): boolean {
  for (const step of steps)
    if (step.op === 'image' || step.op === 'painting') return false
  for (const loaded of loadedMasks(steps)) {
    if (loaded.painting !== undefined && loaded.painting.length > 0)
      return false
    if (!stepsReadOnlyThemselves(loaded.mask.steps)) return false
  }
  return true
}

/** A mask's coverage of `area` as the RGBA pixels `SelectionMix` reads, its share in red, under `key`. */
export function coverageImage(
  coverage: Uint8Array,
  area: Area,
  key: string,
): RenderNode {
  const data = new Uint8Array(coverage.length * CHANNELS)
  for (let at = 0; at < coverage.length; at += 1)
    data[at * CHANNELS] = coverage[at] ?? 0
  return {
    kind: RenderNodeKind.Image,
    key,
    source: {
      kind: PixelSourceKind.Pixels,
      pixels: { width: area.width, height: area.height, data },
    },
  }
}

/** The mask's coverage over `area`, worked out at the level it is drawn at. */
function maskImage(
  step: PlanMask,
  picture: LevelPicture,
  level: number,
  area: Area,
  read: MaskImageRead,
): RenderNode {
  const scale = levelScale(level)
  const drawnAt = {
    x: (scale * picture.size.width) / step.space.width,
    y: (scale * picture.size.height) / step.space.height,
  }
  const inputs = browserMaskInputs(
    step.mask,
    step.images,
    step.painting,
    drawnAt,
    read,
  )
  const box = {
    left: area.left,
    top: area.top,
    right: area.left + area.width,
    bottom: area.top + area.height,
  }
  const region = nodeKey(
    'mask',
    JSON.stringify(step.mask),
    JSON.stringify(step.images),
    `${step.space.width}x${step.space.height}`,
    `${picture.size.width}x${picture.size.height}`,
    String(level),
    areaName(area),
  )
  return paintedRegion(
    region,
    inputs.painting,
    maskReach(step.mask, drawnAt),
    box,
    nodeKey(region, maskReadsName(step.images, step.painting)),
    (key) =>
      coverageImage(
        maskCoverage(step.mask, step.space, inputs, drawnAt, box),
        area,
        key,
      ),
  )
}

/**
 * The picture with a mask layer applied, as the server applies it
 * (`maskedPicture` in `mask-layer.ts`, decision 2 of the masks to-do): the
 * picture mixed with nothing by how much the mask shows each pixel, which
 * shared CPU code works out for the region at the level it is drawn at
 * (decision 9). The mask lies over the canvas, stretched over the picture.
 */
export function maskedPicture(
  input: LevelPicture,
  step: PlanMask,
  level: number,
  read: MaskImageRead,
): LevelPicture {
  return {
    size: input.size,
    drawn: input.drawn,
    region(area) {
      checkArea(input.drawn, area)
      const clear = clearRegion(area)
      const picture = input.region(area)
      const mask = maskImage(step, input, level, area, read)
      const key = nodeKey(
        RenderProgram.SelectionMix,
        clear.drawn.key,
        picture.drawn.key,
        mask.key,
      )
      return {
        nodes: [
          ...clear.nodes,
          ...picture.nodes,
          mask,
          {
            kind: RenderNodeKind.Pass,
            key,
            program: RenderProgram.SelectionMix,
            inputs: [clear.drawn.key, picture.drawn.key, mask.key],
            uniforms: [],
            width: area.width,
            height: area.height,
          },
        ],
        drawn: { key, width: area.width, height: area.height },
      }
    },
  }
}
