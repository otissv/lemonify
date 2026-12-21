import type { LeftOutStep } from '@/features/luts/lut-export'
import { firstPixelLayer, PipelineStepKind } from '@/features/pipeline/pipeline'
import type {
  LeafStep,
  Pipeline,
  PipelineStep,
} from '@/features/pipeline/pipeline'
import { pipelineStepLabel } from '@/features/pipeline/step-problems'

/** The Sharp operations that change each pixel's colour by that colour alone, which is all a LUT can hold. */
const LUT_OPS: ReadonlySet<string> = new Set([
  'negate',
  'linear',
  'recomb',
  'threshold',
  'greyscale',
  'grayscale',
  'gamma',
  'tint',
  'modulate',
])

const NOT_COLOUR = 'A LUT holds only colour changes.'
const HAS_MASK = 'It has a mask.'
const IS_CLIPPED = 'It is clipped to the step below it.'

export type LutExportSteps = {
  /** The steps the LUT is worked out from, in order. */
  steps: LeafStep[]
  leftOut: LeftOutStep[]
}

function reasonToLeaveOut(step: PipelineStep): string | undefined {
  if (step.clipped === true) return IS_CLIPPED
  if (step.kind === PipelineStepKind.MaskLayer) return NOT_COLOUR
  if ('mask' in step && step.mask !== undefined && step.mask.enabled)
    return HAS_MASK
  if (step.kind === PipelineStepKind.Group) return undefined
  if (step.kind === PipelineStepKind.Lut) return undefined
  if (step.kind === PipelineStepKind.Sharp && LUT_OPS.has(step.op))
    return undefined
  return NOT_COLOUR
}

function collect(
  steps: ReadonlyArray<PipelineStep>,
  original: string | undefined,
  found: LutExportSteps,
): void {
  for (const step of steps) {
    // The image the document opens is what a LUT is applied to, not a change to it.
    if (!step.enabled || step.id === original) continue
    const reason = reasonToLeaveOut(step)
    if (reason !== undefined) {
      const name = step.name ?? pipelineStepLabel(step)
      found.leftOut.push({ stepId: step.id, name, reason })
    } else if (step.kind === PipelineStepKind.Group) {
      collect(step.steps, original, found)
    } else if (step.kind !== PipelineStepKind.EmbeddedDocument) {
      found.steps.push(step)
    }
  }
}

/** Which of a pipeline's steps an exported LUT holds, and which it leaves out (LUT decision 1). Steps that are off are neither. */
export function lutExportSteps(pipeline: Pipeline): LutExportSteps {
  const found: LutExportSteps = { steps: [], leftOut: [] }
  collect(pipeline.steps, firstPixelLayer(pipeline)?.id, found)
  return found
}
