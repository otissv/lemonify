import { AiToolId, COLOURISE_STRENGTH } from '@/features/ai/ai-tools'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { AiStep, SharpStep } from '@/features/pipeline/pipeline'

/**
 * An AI step as the key of its kept result sees it. Colourise's result is
 * the model's colour at full Strength, and Strength is drawn over it (AI
 * tools decision 64), so every Strength shares one result and changing it
 * runs nothing again. Every other tool's result follows from all its
 * settings.
 */
export function aiResultIdentity(step: AiStep): AiStep {
  if (step.tool !== AiToolId.Colourise) return step
  return {
    ...step,
    settings: { ...step.settings, strength: COLOURISE_STRENGTH.max },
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
