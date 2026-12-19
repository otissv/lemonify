import type { LutStep } from '@/features/luts/lut-step'
import { NO_LUT_CHOSEN } from '@/features/luts/lut-step'
import { LutInput } from '@/features/luts/lut-lookup'
import { blendSummary } from '@/features/pipeline/step-blend'

/** A LUT step's line in a list: its LUT's name, a linear input, and its blend. */
export function lutSummary(step: LutStep, name: string | undefined): string {
  if (step.lutId === undefined) return NO_LUT_CHOSEN
  const parts = [name ?? 'LUT']
  if (step.input === LutInput.Linear) parts.push('Linear input')
  if (step.blend !== undefined) parts.push(blendSummary(step.blend))
  return parts.join(' · ')
}
