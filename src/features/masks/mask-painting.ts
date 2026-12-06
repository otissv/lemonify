import type { Mask } from '@/features/masks/mask'
import type { Stroke } from '@/features/painting/stroke'

export const ONLY_BRUSH_ON_MASKS = 'A mask is painted with the brush only.'
export const ONLY_GREYS_ON_MASKS = 'A mask is painted in greys only.'
export const NO_SELECTION_ON_MASKS = 'A mask is painted without a selection.'

/** Black, the colour a mask is painted with first: it hides (masks decision 10). */
export const MASK_BLACK = '#000000'
/** White, the colour a mask's eraser paints first: it shows (masks decision 10). */
export const MASK_WHITE = '#ffffff'

/** Whether a colour like #808080 is a grey: its red, green and blue the same. */
export function isGreyColour(colour: string): boolean {
  return /^#([0-9a-f]{2})\1\1$/i.test(colour)
}

/** Why a stroke cannot be painted on a mask, or undefined when it can: a mask takes brush strokes in greys, with no selection. */
export function maskStrokeProblem(stroke: Stroke): string | undefined {
  if (stroke.tool !== 'paint') return ONLY_BRUSH_ON_MASKS
  if (!isGreyColour(stroke.colour)) return ONLY_GREYS_ON_MASKS
  if (stroke.selection !== undefined) return NO_SELECTION_ON_MASKS
  return undefined
}

/** The mask after one more stroke `strokeId` on its painting, which is laid after its steps the first time it is painted (masks decision 6). */
export function paintedMask(mask: Mask, strokeId: string): Mask {
  const laid = mask.steps.some((step) => step.op === 'painting')
  return {
    ...mask,
    steps: laid ? mask.steps : [...mask.steps, { op: 'painting' }],
    painting: { head: strokeId, count: (mask.painting?.count ?? 0) + 1 },
  }
}
