import { AiToolId } from '@/features/ai/ai-tools'
import type { AiStepToolId } from '@/features/ai/ai-tools'
import type { AiContent } from '@/features/ai/ai-tools'
import type { AiStep } from '@/features/pipeline/pipeline'

/** How the picture stands in for an AI step's result while it has none. */
export const AiStandInKind = {
  /** Scaled by a factor, for a tool that changes the size, so what is drawn above it is in the right place (decision 7 of the browser preview to-do). */
  Scale: 'scale',
  /** Passed on unchanged, for a tool with no stand-in (decision 8). */
  PassThrough: 'pass-through',
} as const

export type AiStandIn =
  | { kind: typeof AiStandInKind.Scale; factor: number }
  | { kind: typeof AiStandInKind.PassThrough }

/** What stands in for an AI step's result. */
export type AiStandInRule = (step: AiContent<AiStep>) => AiStandIn

/** The stand-in of each AI tool; adding a tool adds an entry here. */
const AI_STAND_INS: { [Tool in AiStepToolId]: AiStandInRule } = {
  [AiToolId.Upscale]: (step) => ({
    kind: AiStandInKind.Scale,
    factor: step.settings.scale,
  }),
}

/** What stands in for this AI step's result until it has one. */
export function aiStandIn(step: AiContent<AiStep>): AiStandIn {
  return AI_STAND_INS[step.tool](step)
}
