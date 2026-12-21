import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { AiStep, SharpStep } from '@/features/pipeline/pipeline'
import type { AppliedStep } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanSubjectResize } from '@/features/pipeline/plan/plan-steps'
import { renderKey } from '@/features/pipeline/plan/render-key'
import type {
  KeyedStep,
  KeyedSubjectResize,
} from '@/features/pipeline/plan/render-key'
import {
  isSubjectResize,
  subjectModel,
  withoutSubject,
} from '@/features/smart-crop/subject-resize'

/** Whether a step waits on AI work before it can be drawn: an AI step, or a Subject (AI) resize, which waits on U²-Net's matte (AI tools decision 59). */
export function waitsOnAi(step: AppliedStep): step is AiStep | SharpStep {
  if (step.kind === PipelineStepKind.Ai) return true
  return step.kind === PipelineStepKind.Sharp && isSubjectResize(step)
}

/** A Subject (AI) resize as the key sees it. Its matte follows from the steps before it and the model, so naming the model is enough. */
export function subjectResizeIdentity(step: SharpStep): KeyedSubjectResize {
  return {
    kind: 'subject-resize',
    options: step.options,
    model: subjectModel(),
  }
}

/** The key U²-Net's matte of the picture before a Subject (AI) resize is kept under: everything before the step and the model, not the resize's own options, so a new width, height or fit reuses it. */
export function subjectMatteKey(
  baseKey: string,
  before: ReadonlyArray<KeyedStep>,
): Promise<string> {
  return renderKey(baseKey, [
    ...before,
    { kind: 'subject-matte', model: subjectModel() },
  ])
}

/** What the engine draws for a Subject (AI) resize once its matte is kept. */
export function subjectResizeStep(
  step: SharpStep,
  matte: string,
): PlanSubjectResize {
  return {
    kind: 'subject-resize',
    options: withoutSubject(step.options),
    matte,
  }
}

/** What stands in for a Subject (AI) resize until its matte is kept: a plain cover resize to the same size, so what comes after it is drawn in the right place. */
export function subjectStandIn(step: SharpStep): SharpStep {
  return { ...step, options: withoutSubject(step.options) }
}
