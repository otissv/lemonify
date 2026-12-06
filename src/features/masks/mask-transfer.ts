import type { AppliedMaskReads } from '@/features/masks/applied-mask-stroke'
import {
  canvasSize,
  carriedMask,
  maskAndSpace,
  samePictureSteps,
  spaceCorners,
} from '@/features/masks/loaded-mask-shape'
import type { MaskSpace } from '@/features/masks/loaded-mask-shape'
import { asStepMask } from '@/features/masks/mask'
import { FULL_STRENGTH } from '@/features/painting/selection-modes'
import type { StepMask } from '@/features/masks/mask'
import { InvalidChangeError } from '@/features/pipeline/document-change'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'
import { isPlacedStep } from '@/features/pipeline/placed-step'

const ANOTHER_STEP = 'Move or copy a mask to another step.'
const SAME_PICTURE =
  'Move or copy a mask between steps of the same picture, not into or out of an embedded document layer.'

/** Where a mask given to `step` lies: following a pixel layer, as a layer mask does unless pinned (decision 5); over the canvas on any other step, pinned on a layer whose size is known only once it is drawn. */
function targetSpace(step: PipelineStep): {
  space: MaskSpace
  pinned: boolean
} {
  if (isPixelLayer(step))
    return { space: { kind: 'layer', layer: step }, pinned: false }
  return {
    space: { kind: 'canvas' },
    pinned: isPlacedStep(step) && step.kind !== PipelineStepKind.MaskLayer,
  }
}

/**
 * The mask step `fromId`'s mask becomes on step `toId` when it is moved or
 * copied there (masks decisions 13 and 17), lying where it shows on the
 * canvas now. Between steps whose masks lie in the same space it is the mask
 * as it is, its painting shared; otherwise it is carried whole as a loaded
 * mask (decision 16), its painting's strokes included, placed where its
 * space lies on the other step, so every part lands exactly where it was.
 */
export async function transferredMask(
  reads: AppliedMaskReads,
  pipeline: Pipeline,
  fromId: string,
  toId: string,
): Promise<StepMask> {
  if (fromId === toId) throw new InvalidChangeError(ANOTHER_STEP)
  const steps = samePictureSteps(pipeline.steps)
  const from = steps.find((step) => step.id === fromId)
  const to = steps.find((step) => step.id === toId)
  if (from === undefined || to === undefined)
    throw new InvalidChangeError(SAME_PICTURE)
  const { mask, space } = maskAndSpace(from)
  const enabled =
    from.kind === PipelineStepKind.MaskLayer
      ? true
      : (from.mask?.enabled ?? true)
  const target = targetSpace(to)
  const canvas = canvasSize(pipeline)
  const over = await spaceCorners(reads, canvas, space, target.space)
  if (over === undefined && space.kind === target.space.kind)
    return { ...asStepMask(mask, target.pinned), enabled }
  return {
    density: 100,
    steps: [
      {
        op: 'shape',
        mode: 'add',
        strength: FULL_STRENGTH,
        shape: {
          kind: 'mask',
          mask: await carriedMask(reads, canvas, mask, over),
        },
      },
    ],
    enabled,
    pinned: target.pinned,
  }
}
