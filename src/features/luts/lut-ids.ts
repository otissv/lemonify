import {
  PipelineStepKind,
  isGroupMember,
  leafSteps,
} from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'

/** Every distinct library LUT these steps use, at any depth, including those of steps that are off. */
export function stepLutIds(steps: ReadonlyArray<PipelineStep>): string[] {
  const ids = new Set<string>()
  for (const step of leafSteps({ steps })) {
    if (step.kind !== PipelineStepKind.Lut || step.lutId === undefined) continue
    ids.add(step.lutId)
  }
  return [...ids]
}

function remapSteps(
  steps: ReadonlyArray<PipelineStep>,
  ids: ReadonlyMap<string, string>,
): PipelineStep[] {
  return steps.map((step): PipelineStep => {
    if (step.kind === PipelineStepKind.Group) {
      return {
        ...step,
        steps: remapSteps(step.steps, ids).filter(isGroupMember),
      }
    }
    if (step.kind === PipelineStepKind.EmbeddedDocument) {
      return { ...step, steps: remapSteps(step.steps, ids) }
    }
    if (step.kind !== PipelineStepKind.Lut || step.lutId === undefined)
      return step
    const lutId = ids.get(step.lutId)
    if (lutId === undefined) {
      throw new RangeError(`There is no LUT to stand for ${step.lutId}.`)
    }
    return { ...step, lutId }
  })
}

/** The pipeline with each library LUT its steps use, at any depth, named by its entry in `ids`. Throws a RangeError for one with no entry. */
export function remapLutIds(
  pipeline: Pipeline,
  ids: ReadonlyMap<string, string>,
): Pipeline {
  return { ...pipeline, steps: remapSteps(pipeline.steps, ids) }
}
