import { z } from 'zod'

import { storedSettings } from '@/features/painting/brush-settings'
import { SELECTION_SHAPE_MODES } from '@/features/painting/selection'
import {
  FULL_STRENGTH,
  StrengthSchema,
} from '@/features/painting/selection-modes'
import { BucketStrokeSchema } from '@/features/painting/stroke'

/** The selection tools' settings (decision 38 of the painting to-do): how a new shape joins what is selected and how strongly, and how the magic wand picks pixels, as the paint bucket does. */
export const SelectSettingsSchema = z.strictObject({
  mode: z.enum(SELECTION_SHAPE_MODES),
  /** How strongly each new shape joins (masks decision 19). */
  strength: StrengthSchema,
  tolerance: BucketStrokeSchema.shape.tolerance,
  contiguous: BucketStrokeSchema.shape.contiguous,
})
export type SelectSettings = z.output<typeof SelectSettingsSchema>

export const DEFAULT_SELECT_SETTINGS: Readonly<SelectSettings> = {
  mode: 'new',
  strength: FULL_STRENGTH,
  tolerance: 32,
  contiguous: true,
}

/** The selection tools' settings read back from this browser. */
export function storedSelectSettings(stored: unknown): SelectSettings {
  return storedSettings(
    SelectSettingsSchema,
    SelectSettingsSchema.shape,
    DEFAULT_SELECT_SETTINGS,
    stored,
  )
}
