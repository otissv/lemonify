import { maskStrokeProblem, paintedMask } from '@/features/masks/mask-painting'
import type { MaskStep } from '@/features/masks/mask'
import { canvasShape, selectionOf } from '@/features/painting/selection'
import type { Selection, SelectionStep } from '@/features/painting/selection'
import { FULL_STRENGTH } from '@/features/painting/selection-modes'
import { CarriedMaskSchema, StrokeSchema } from '@/features/painting/stroke'
import type { CarriedMask, Stroke } from '@/features/painting/stroke'
import type { Size } from '@/features/pipeline/layer-geometry'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

/** A Quick Mask edit that cannot be made: a stroke that is not a brush stroke in a grey, or past a mask's limits. */
export class QuickMaskError extends Error {
  override readonly name = 'QuickMaskError'
}

/** The quick mask a selection already is: one loaded mask, added whole. */
function madeQuickMask(selection: Selection): CarriedMask | undefined {
  const [only, ...rest] = selection.steps
  if (only === undefined || rest.length > 0 || only.op !== 'shape')
    return undefined
  if (only.mode !== 'add' || only.strength !== FULL_STRENGTH) return undefined
  return only.shape.kind === 'mask' ? only.shape.mask : undefined
}

/** A selection's steps as a mask's: the same, but an invert, which a selection makes within the part of the layer over the canvas, kept within it. */
function asMaskSteps(
  steps: ReadonlyArray<SelectionStep>,
  clip: Stroke['clip'],
): MaskStep[] {
  const masked: MaskStep[] = []
  for (const step of steps) {
    masked.push(step)
    if (step.op === 'invert')
      masked.push({
        op: 'shape',
        mode: 'intersect',
        strength: FULL_STRENGTH,
        shape: canvasShape(clip),
      })
  }
  return masked
}

function checked(candidate: CarriedMask): CarriedMask {
  const parsed = CarriedMaskSchema.safeParse(candidate)
  if (parsed.success) return parsed.data
  throw new QuickMaskError(
    writtenIssueMessage(parsed.error, 'That quick mask is not valid.'),
  )
}

/**
 * The quick mask a pixel layer's selection becomes (Quick Mask, masks
 * decision 13): a mask in the layer's own coordinates over a space the
 * canvas's size, as a layer's own mask lies, that selects what the
 * selection does. Nothing selected starts it black; a selection that is a
 * quick mask already goes on from it.
 */
export function quickMaskOf(
  selection: Selection | undefined,
  clip: Stroke['clip'],
  canvas: Size,
): CarriedMask {
  const made = selection === undefined ? undefined : madeQuickMask(selection)
  if (made !== undefined) return made
  return checked({
    mask: { density: 100, steps: asMaskSteps(selection?.steps ?? [], clip) },
    canvas: { width: canvas.width, height: canvas.height },
  })
}

/** The quick mask with one more brush stroke in a grey laid on it, its painting laid after its steps the first time (masks decisions 6 and 10). */
export function withQuickMaskStroke(
  applied: CarriedMask,
  stroke: Stroke,
): CarriedMask {
  const problem = maskStrokeProblem(stroke)
  if (problem !== undefined) throw new QuickMaskError(problem)
  const plain = StrokeSchema.parse(stroke)
  return checked({
    ...applied,
    mask: paintedMask(applied.mask, stroke.id),
    painting: [...(applied.painting ?? []), plain],
  })
}

/** The quick mask with a part added to the end of its list, such as a shape or a gradient drawn with the mask tools (masks decision 18). */
export function withQuickMaskPart(
  applied: CarriedMask,
  part: MaskStep,
): CarriedMask {
  return checked({
    ...applied,
    mask: { ...applied.mask, steps: [...applied.mask.steps, part] },
  })
}

/** The selection a quick mask makes: the mask loaded whole, greys included, as Load mask as selection loads one (masks decision 16). */
export function quickMaskSelection(applied: CarriedMask): Selection {
  return selectionOf({ kind: 'mask', mask: applied })
}
