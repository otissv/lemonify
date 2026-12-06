import { asStepMask, maskOf } from '../../../src/features/masks/mask.ts'
import type { Mask, StepMask } from '../../../src/features/masks/mask.ts'
import type { DocumentChange } from '../../../src/features/pipeline/document-change.ts'
import { PipelineStepKind } from '../../../src/features/pipeline/pipeline.ts'
import type { PipelineStep } from '../../../src/features/pipeline/pipeline.ts'
import { ValidationError } from '../../../src/server/errors.ts'

type Switch = 'on' | 'off'

/** The mask flags of `document step set`, as parsed. */
export interface MaskFlags {
  mask?: Mask | undefined
  noMask: boolean
  maskEnabled?: Switch | undefined
  maskPinned?: Switch | undefined
}

export const MASK_FLAGS_HELP = `  --mask <json>        A new mask: a mask layer's, or any other step's own mask, which keeps
                       whether it is on and pinned (JSON: inline, @file.json, or - for stdin;
                       its schema is in \`pnpm images schema "document step set"\`)
  --no-mask            Delete the step's own mask, so the step shows everywhere
  --mask-enabled <on|off>  Switch the step's own mask on or off, keeping it
  --mask-pinned <on|off>   Pin a layer's own mask to the canvas, so it stays put when the layer
                       moves, scales or turns; off, it follows the layer`

function current(step: PipelineStep): StepMask | undefined {
  if (step.kind === PipelineStepKind.MaskLayer) return asStepMask(step.mask)
  return step.mask
}

/**
 * The `set-mask` change the mask flags ask for (masks decisions 3, 5 and 7),
 * or undefined when none is given. A mask layer's mask has no switch or pin
 * of its own: the layer's own switch turns it off.
 */
export function maskFlagsChange(
  step: PipelineStep,
  flags: MaskFlags,
): DocumentChange | undefined {
  const { mask, noMask, maskEnabled, maskPinned } = flags
  const switched = maskEnabled !== undefined || maskPinned !== undefined
  if (noMask) {
    if (mask !== undefined || switched)
      throw new ValidationError('Give --no-mask on its own.')
    if (step.kind === PipelineStepKind.MaskLayer)
      throw new ValidationError(
        'A mask layer always has its mask; remove the layer instead.',
      )
    return { type: 'set-mask', stepId: step.id, mask: null }
  }
  if (mask === undefined && !switched) return undefined
  if (switched && step.kind === PipelineStepKind.MaskLayer)
    throw new ValidationError(
      'A mask layer has no --mask-enabled or --mask-pinned; switch the layer off instead.',
    )
  const was = current(step)
  const base = mask ?? (was === undefined ? undefined : maskOf(was))
  if (base === undefined)
    throw new ValidationError('That step has no mask; give --mask first.')
  return {
    type: 'set-mask',
    stepId: step.id,
    mask: {
      ...base,
      enabled: switchOf(maskEnabled, was?.enabled ?? true),
      pinned: switchOf(maskPinned, was?.pinned ?? false),
    },
  }
}

function switchOf(given: Switch | undefined, kept: boolean): boolean {
  return given === undefined ? kept : given === 'on'
}
