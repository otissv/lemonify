import {
  AiToolId,
  COLOURISE_STRENGTH,
  DEBLUR_STRENGTH,
  LOW_LIGHT_STRENGTH,
} from '@/features/ai/ai-tools'
import type { Canvas } from '@/features/pipeline/canvas'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { AiStep, SharpStep } from '@/features/pipeline/pipeline'
import type { PlanStepMask } from '@/features/pipeline/plan/plan-steps'
import { PERCENT } from '@/lib/numbers'

/**
 * An AI step as the key of its kept result sees it. Colourise's, Deblur's
 * and Low-light enhance's results are kept at full Strength, and Strength is
 * drawn over them (AI tools decisions 64, 70 and 75), so every Strength shares one result
 * and changing it runs nothing again. Every other tool's result follows from
 * all its settings.
 */
export function aiResultIdentity(step: AiStep): AiStep {
  switch (step.tool) {
    case AiToolId.Colourise:
      return {
        ...step,
        settings: { ...step.settings, strength: COLOURISE_STRENGTH.max },
      }
    case AiToolId.Deblur:
      return {
        ...step,
        settings: { ...step.settings, strength: DEBLUR_STRENGTH.max },
      }
    case AiToolId.LowLight:
      return {
        ...step,
        settings: { ...step.settings, strength: LOW_LIGHT_STRENGTH.max },
      }
    default:
      return step
  }
}

/**
 * What draws an AI step's settings over its kept result: for Colourise below
 * full Strength, Sharp's `modulate` with the Strength as its saturation,
 * which scales the colour in LCh and so mixes it with grey of the same
 * lightness. None when the result is drawn as it is.
 */
export function aiResultFinish(step: AiStep): SharpStep | undefined {
  if (step.tool !== AiToolId.Colourise) return undefined
  const { strength } = step.settings
  if (strength >= COLOURISE_STRENGTH.max) return undefined
  return {
    id: step.id,
    kind: PipelineStepKind.Sharp,
    op: 'modulate',
    options: { saturation: strength / COLOURISE_STRENGTH.max },
    enabled: true,
  }
}

/** The Strength an AI step's kept result is mixed with the picture before it by, when it is below full: Deblur's and Low-light enhance's (AI tools decisions 70 and 75). */
function mixedStrength(step: AiStep): number | undefined {
  switch (step.tool) {
    case AiToolId.Deblur:
      return step.settings.strength < DEBLUR_STRENGTH.max
        ? step.settings.strength
        : undefined
    case AiToolId.LowLight:
      return step.settings.strength < LOW_LIGHT_STRENGTH.max
        ? step.settings.strength
        : undefined
    default:
      return undefined
  }
}

/**
 * How much of an AI step's kept result shows over the picture before it, as
 * a step mask that shows it evenly: for Deblur and Low-light enhance below
 * full Strength, a mask with no steps whose density hides the result by what
 * Strength leaves out (AI tools decisions 70 and 75), so the result is mixed
 * with the picture before the step. None when the result replaces the
 * picture.
 */
export function aiResultMix(
  step: AiStep,
  canvas: Canvas,
): PlanStepMask | undefined {
  const strength = mixedStrength(step)
  if (strength === undefined) return undefined
  return {
    mask: { density: PERCENT - strength, steps: [] },
    canvas: { width: canvas.width, height: canvas.height },
    images: {},
  }
}
