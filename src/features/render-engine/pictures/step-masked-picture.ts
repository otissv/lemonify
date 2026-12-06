import { placedMaskCoverage } from '@/features/masks/placed-mask'
import { layerFrame } from '@/features/painting/layer-space'
import type { Size } from '@/features/pipeline/layer-geometry'
import type { PlanStepMask } from '@/features/pipeline/plan/plan-steps'
import { nodeKey } from '@/features/render-engine/passes/node-key'
import {
  areaName,
  checkArea,
  levelScale,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import { coverageImage } from '@/features/render-engine/pictures/masked-picture'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderNode } from '@/features/render-engine/render-graph'

/** A step's mask's coverage over `area` at the level it is drawn at, following its layer when it has a placement. */
function stepMaskImage(
  mask: PlanStepMask,
  picture: LevelPicture,
  layerImage: Size | undefined,
  level: number,
  area: Area,
): RenderNode {
  const scale = levelScale(level)
  const frame =
    mask.placement === undefined
      ? undefined
      : layerFrame(mask.canvas, layerImage, mask.placement)
  const coverage = placedMaskCoverage(
    mask.mask,
    { images: new Map() },
    mask.canvas,
    {
      x: (scale * picture.size.width) / mask.canvas.width,
      y: (scale * picture.size.height) / mask.canvas.height,
    },
    {
      left: area.left,
      top: area.top,
      right: area.left + area.width,
      bottom: area.top + area.height,
    },
    frame,
  )
  return coverageImage(
    coverage,
    area,
    nodeKey(
      'step-mask',
      JSON.stringify(mask.mask),
      JSON.stringify(mask.placement ?? null),
      layerImage === undefined
        ? '-'
        : `${layerImage.width}x${layerImage.height}`,
      `${mask.canvas.width}x${mask.canvas.height}`,
      `${picture.size.width}x${picture.size.height}`,
      String(level),
      areaName(area),
    ),
  )
}

/**
 * The picture a step made, shown only where its own mask shows, as the
 * server mixes it (`maskedResult` in `step-mask.ts`, masks decisions 3, 5
 * and 7): `before` where the mask is black, `after` where white, mixed by
 * `SelectionMix` in between. The mask's coverage is worked out by shared CPU
 * code for each region at the level it is drawn at (decision 9), following
 * its layer, whose image is `layerImage` in size, when it has a placement.
 */
export function stepMaskedPicture(
  before: LevelPicture,
  after: LevelPicture,
  mask: PlanStepMask,
  layerImage: Size | undefined,
  level: number,
): LevelPicture {
  if (
    before.drawn.width !== after.drawn.width ||
    before.drawn.height !== after.drawn.height
  ) {
    throw new RenderPlanError(
      'A step drawn through its mask in the browser must keep the size of the picture.',
    )
  }
  return {
    size: after.size,
    drawn: after.drawn,
    region(area) {
      checkArea(after.drawn, area)
      const was = before.region(area)
      const now = after.region(area)
      const coverage = stepMaskImage(mask, after, layerImage, level, area)
      const key = nodeKey(
        RenderProgram.SelectionMix,
        was.drawn.key,
        now.drawn.key,
        coverage.key,
      )
      return {
        nodes: [
          ...was.nodes,
          ...now.nodes,
          coverage,
          {
            kind: RenderNodeKind.Pass,
            key,
            program: RenderProgram.SelectionMix,
            inputs: [was.drawn.key, now.drawn.key, coverage.key],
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
