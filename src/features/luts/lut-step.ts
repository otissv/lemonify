import { z } from 'zod'

import { LutInput } from '@/features/luts/lut-lookup'
import { StepMaskSchema } from '@/features/masks/mask'
import { stepBlendSchema } from '@/features/pipeline/step-blend'
import {
  stepClippedSchema,
  stepEnabledSchema,
  stepNameSchema,
} from '@/features/pipeline/step-common'

/** The kind of a LUT step (LUT decision 5). */
export const LUT_STEP_KIND = 'lut'

export const LUT_STEP_LABEL = 'LUT'

export const LutInputSchema = z.enum(LutInput)

/** What the step tells the person when it cannot be applied. */
export const NO_LUT_CHOSEN = 'No LUT chosen yet'
export const LUT_GONE = 'This LUT is no longer available.'

/**
 * A LUT step: the picture before it looked up in a LUT from the library. Its
 * strength is its blend's opacity, from the picture before the step to the
 * LUT's result.
 */
export const LutStepSchema = z.strictObject({
  id: z.uuid(),
  kind: z.literal(LUT_STEP_KIND),
  enabled: stepEnabledSchema,
  name: stepNameSchema,
  mask: StepMaskSchema.optional(),
  clipped: stepClippedSchema,
  /** The library LUT; absent until one is chosen. */
  lutId: z.string().min(1).optional(),
  /** The colour space the LUT expects (LUT decision 8). */
  input: LutInputSchema,
  blend: stepBlendSchema.optional(),
})
export type LutStep = z.output<typeof LutStepSchema>

/** A new LUT step, of this LUT when one is given. */
export function createLutStep(lutId?: string): LutStep {
  return {
    id: crypto.randomUUID(),
    kind: LUT_STEP_KIND,
    enabled: true,
    ...(lutId === undefined ? {} : { lutId }),
    input: LutInput.Srgb,
  }
}
