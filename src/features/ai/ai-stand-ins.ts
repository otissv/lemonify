import { AiToolId } from '@/features/ai/ai-tools'
import type { AiWork } from '@/features/ai/ai-tools'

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
export type AiStandInRule = (work: AiWork) => AiStandIn

/** What stands in for this AI work's result until it has one; adding a tool adds a case here. Denoise, Face restoration, Colourise, Deblur and Low-light enhance keep the size, so the picture passes on unchanged (AI tools decisions 36, 42, 62, 68 and 73); Saliency's matte is the size of the picture it was worked out from, and a Subject (AI) resize waiting on it is drawn as a plain cover resize (decision 59). */
export function aiStandIn(work: AiWork): AiStandIn {
  switch (work.tool) {
    case AiToolId.Upscale:
      return { kind: AiStandInKind.Scale, factor: work.settings.scale }
    case AiToolId.Denoise:
    case AiToolId.FaceRestore:
    case AiToolId.Colourise:
    case AiToolId.Deblur:
    case AiToolId.LowLight:
    case AiToolId.Saliency:
      return { kind: AiStandInKind.PassThrough }
  }
}
