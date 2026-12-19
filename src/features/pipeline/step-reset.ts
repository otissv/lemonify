import { aiToolSchema } from '@/features/ai/ai-tools'
import { REVEAL_ALL } from '@/features/masks/mask'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import {
  PipelineStepKind,
  PipelineStepSchema,
  originalSourceId,
} from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'
import { startingSharpOptions } from '@/features/pipeline/sharp-starting-options'
import { LutInput } from '@/features/luts/lut-lookup'
import { DEFAULT_PORTRAIT_FOCUS_SETTINGS } from '@/features/portrait-focus/portrait-focus'
import type { PictureSize } from '@/features/pipeline/canvas'
import type { z } from 'zod'

/** An AI tool and the settings its catalogue starts a new step with. */
export const AiStartingSchema = aiToolSchema({})

export type AiStarting = z.output<typeof AiStartingSchema>

type ResetChange = Extract<DocumentChange, { type: 'reset-step' }>

/** What a step starts from that the pipeline alone does not say. */
export interface ResetStarting {
  /** The settings an AI step's catalogue starts from. */
  ai?: AiStarting
  /** The size of the picture the step acts on, which a resize starts at. */
  size?: PictureSize
}

/** The change that resets a step; an AI step needs the settings its catalogue starts from, and a resize the size of its picture. */
export function resetChangeFor(
  step: PipelineStep,
  { ai, size }: ResetStarting = {},
): ResetChange {
  return {
    type: 'reset-step',
    stepId: step.id,
    ...(ai === undefined ? {} : { ai }),
    ...(size === undefined ? {} : { size }),
  }
}

/**
 * A step as a new one of its kind starts, keeping what makes it this step: its
 * id, name, whether it is on, a layer's image and a container's steps. A Sharp
 * step gets the options the website starts it with (a resize the size given)
 * and loses its blend; an AI step the settings given; a layer or an embedded
 * document layer the default placement; a mask layer a mask that shows
 * everything; a Portrait focus step the settings a new one starts with,
 * keeping its depth. A group has nothing to reset. Undefined
 * when an AI step is not given settings for its own tool.
 */
export function resetStep(
  pipeline: Pipeline,
  step: PipelineStep,
  { ai, size }: ResetStarting,
): PipelineStep | undefined {
  if (step.kind === PipelineStepKind.Sharp) {
    const { blend: _blend, ...unblended } = step
    const imageId = originalSourceId(pipeline)
    const options = startingSharpOptions(step.op, { imageId, size })
    return { ...unblended, options }
  }
  if (step.kind === PipelineStepKind.Ai) {
    if (ai === undefined || ai.tool !== step.tool) return undefined
    return PipelineStepSchema.parse({ ...step, ...ai })
  }
  if (step.kind === PipelineStepKind.Group) return step
  if (step.kind === PipelineStepKind.MaskLayer)
    return { ...step, mask: REVEAL_ALL }
  if (step.kind === PipelineStepKind.PortraitFocus)
    return { ...step, settings: DEFAULT_PORTRAIT_FOCUS_SETTINGS }
  if (step.kind === PipelineStepKind.Lut) {
    const { blend: _blend, ...unblended } = step
    return { ...unblended, input: LutInput.Srgb }
  }
  return { ...step, ...DEFAULT_LAYER_SETTINGS }
}
