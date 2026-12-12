import { AiToolId } from '@/features/ai/ai-tools'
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

/** What stands in for this AI step's result until it has one; adding a tool adds a case here. Denoise and Face restoration keep the size, so the picture passes on unchanged (AI tools decisions 36 and 42). */
export function aiStandIn(step: AiContent<AiStep>): AiStandIn {
  switch (step.tool) {
    case AiToolId.Upscale:
      return { kind: AiStandInKind.Scale, factor: step.settings.scale }
    case AiToolId.Denoise:
    case AiToolId.FaceRestore:
      return { kind: AiStandInKind.PassThrough }
  }
}
