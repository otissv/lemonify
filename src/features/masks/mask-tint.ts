import { z } from 'zod'

import { storedSettings } from '@/features/painting/brush-settings'
import { StrokeColourSchema } from '@/features/painting/stroke'
import { PERCENT } from '@/lib/numbers'

/** The tint over what a mask hides while it is edited (masks decision 25): its colour, and how opaque it is where the mask is black. About the screen only, kept in this browser. */
export const MaskTintSchema = z.strictObject({
  colour: StrokeColourSchema,
  opacity: z.number().int().min(0).max(PERCENT),
})
export type MaskTint = z.output<typeof MaskTintSchema>

/** A half see-through red, as Photoshop's overlay. */
export const DEFAULT_MASK_TINT: Readonly<MaskTint> = {
  colour: '#ff0000',
  opacity: 50,
}

/** The tint read back from this browser. */
export function storedMaskTint(stored: unknown): MaskTint {
  return storedSettings(
    MaskTintSchema,
    MaskTintSchema.shape,
    DEFAULT_MASK_TINT,
    stored,
  )
}
