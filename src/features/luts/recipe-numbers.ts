import type { SharpStep } from '@/features/pipeline/pipeline'
import { ColourOperation } from '@/features/render-engine/programs'
import {
  gammaDraw,
  greyscaleDraw,
  linearDraw,
  modulateDraw,
  recombDraw,
  thresholdDraw,
  tintDraw,
  UNCHANGED,
} from '@/features/render-engine/versions/sharp/colour-numbers'
import type { ColourDraw } from '@/features/render-engine/versions/sharp/colour-numbers'
import { sharpOpSchema } from '@/lib/images/sharp/ops'
import type { SharpOp } from '@/lib/images/sharp/ops'

/** Every channel times 1 plus 0: a step that changes nothing, kept because its blend may. */
const AS_IT_IS = [ColourOperation.Linear, 1, 1, 1, 0, 0, 0] as const

function drawOf(op: SharpOp): ColourDraw {
  switch (op.op) {
    case 'negate':
      // A recipe has no alpha, so whether alpha is negated too does not matter.
      return [ColourOperation.Negate]
    case 'linear':
      return linearDraw(op)
    case 'recomb':
      return recombDraw(op)
    case 'threshold':
      return thresholdDraw(op)
    case 'greyscale':
    case 'grayscale':
      return greyscaleDraw(op)
    case 'gamma':
      return gammaDraw(op)
    case 'tint':
      return tintDraw(op)
    case 'modulate':
      return modulateDraw(op)
    default:
      return undefined
  }
}

/**
 * A Sharp colour step as a recipe runs it: its `ColourOperation` and the
 * numbers it takes, the same for the server and both browser engines.
 * Undefined for a step or options a recipe cannot hold.
 */
export function recipeNumbers(
  step: Pick<SharpStep, 'op' | 'options'>,
): ReadonlyArray<number> | undefined {
  const parsed = sharpOpSchema.safeParse({ ...step.options, op: step.op })
  if (!parsed.success) return undefined
  const drawn = drawOf(parsed.data)
  return drawn === UNCHANGED ? AS_IT_IS : drawn
}
