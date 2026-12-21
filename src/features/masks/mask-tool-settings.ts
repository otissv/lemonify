import { z } from 'zod'

import {
  MASK_BLACK,
  MASK_WHITE,
  ONLY_GREYS_ON_MASKS,
  isGreyColour,
} from '@/features/masks/mask-painting'
import {
  FULL_STRENGTH,
  SELECTION_MODES,
  StrengthSchema,
} from '@/features/painting/selection-modes'
import { StrokeColourSchema } from '@/features/painting/stroke'

const GreySchema = StrokeColourSchema.refine(isGreyColour, ONLY_GREYS_ON_MASKS)

/** The colours a mask is painted with (masks decision 10): the brush paints the foreground and the eraser the background, black and white to start with. */
export const MaskColoursSchema = z.strictObject({
  foreground: GreySchema,
  background: GreySchema,
})
export type MaskColours = z.output<typeof MaskColoursSchema>

export const DEFAULT_MASK_COLOURS: Readonly<MaskColours> = {
  foreground: MASK_BLACK,
  background: MASK_WHITE,
}

/** How a shape or gradient drawn on a mask joins its list, and how strongly (masks decision 18). */
export const MaskPartSettingsSchema = z.strictObject({
  mode: z.enum(SELECTION_MODES),
  strength: StrengthSchema,
})
export type MaskPartSettings = z.output<typeof MaskPartSettingsSchema>

export const DEFAULT_MASK_PART_SETTINGS: Readonly<MaskPartSettings> = {
  mode: 'add',
  strength: FULL_STRENGTH,
}
