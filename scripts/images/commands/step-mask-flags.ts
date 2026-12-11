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
  maskFromSelection?: 'reveal' | 'hide' | undefined
}

export const MASK_FLAGS_HELP = `  --mask <json>        A new mask: a mask layer's, or any other step's own mask, which keeps
                       whether it is on and pinned (JSON: inline, @file.json, or - for stdin;
                       its schema is in \`pnpm images schema "document step set"\`)
  --no-mask            Delete the step's own mask, so the step shows everywhere
  --mask-enabled <on|off>  Switch the step's own mask on or off, keeping it
  --mask-pinned <on|off>   Pin a layer's own mask to the canvas, so it stays put when the layer
                       moves, scales or turns; off, it follows the layer
  --mask-from-selection <reveal|hide>  Give a pixel layer a mask, replacing any it has, that shows (reveal)
                       or hides (hide) what is selected on it, and select nothing
  --mask-from-transparency  Give a pixel layer a mask, replacing any it has, that shows it as far as its
                       image and painting are opaque; the image is left unchanged
  --copy-mask-from <stepId>  Give the step a copy of another step's mask, lying where it shows on
                       the canvas now; it replaces the step's own mask
  --move-mask-from <stepId>  The same, and take the mask from the other step, as one change`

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
  const { mask, noMask, maskEnabled, maskPinned, maskFromSelection } = flags
  const switched = maskEnabled !== undefined || maskPinned !== undefined
  if (maskFromSelection !== undefined) {
    if (mask !== undefined || noMask || switched)
      throw new ValidationError('Give --mask-from-selection on its own.')
    return {
      type: 'mask-from-selection',
      stepId: step.id,
      hide: maskFromSelection === 'hide',
    }
  }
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

/** Where `--copy-mask-from` or `--move-mask-from` takes a mask from, or undefined when neither is given. */
export function transferSource(
  copyFrom: string | undefined,
  moveFrom: string | undefined,
): { stepId: string; move: boolean } | undefined {
  if (copyFrom !== undefined && moveFrom !== undefined)
    throw new ValidationError(
      'Give --copy-mask-from or --move-mask-from, not both.',
    )
  if (copyFrom !== undefined) return { stepId: copyFrom, move: false }
  if (moveFrom !== undefined) return { stepId: moveFrom, move: true }
  return undefined
}

/** The `set-masks` change that gives step `toId` the mask the core made for it, and takes it from where it was when moved (masks decision 17). */
export function transferChange(
  from: { stepId: string; move: boolean },
  toId: string,
  mask: StepMask,
): DocumentChange {
  return {
    type: 'set-masks',
    masks: [
      { stepId: toId, mask },
      ...(from.move ? [{ stepId: from.stepId, mask: null }] : []),
    ],
  }
}

function switchOf(given: Switch | undefined, kept: boolean): boolean {
  return given === undefined ? kept : given === 'on'
}
