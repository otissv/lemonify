import { z } from 'zod'

import { ClickPromptSchema } from '@/features/ai/click-prompt'
import { PictureBase64Schema } from '@/features/ai/picture-base64'
import {
  SELECTION_MODES,
  StrengthSchema,
} from '@/features/painting/selection-modes'

/** The name Click to select's masks are saved to the library under. */
export const CLICK_SELECT_IMAGE = 'click-select.png'

/** What a Click to select preview or result is worked out from: the clicks on pixel layer `fromId` (the step itself when left out), for step `stepId`'s mask. */
export const ClickSelectTargetSchema = z.strictObject({
  documentId: z.string().min(1),
  stepId: z.string().min(1),
  fromId: z.string().min(1).optional(),
  /** A model from the segmentation catalogue; its first when left out. */
  model: z.string().min(1).optional(),
  /** Points and a box in the pixel layer's own pixels (AI tools decision 15). */
  prompt: ClickPromptSchema,
})
export type ClickSelectTarget = z.input<typeof ClickSelectTargetSchema>

/**
 * Click to select on a step's mask (AI tools decisions 12 to 15): what the
 * clicks select on the pixel layer is added to the step's mask as an image
 * part, which it is given when it has none (decision 14). The clicks are not
 * kept, and the layer's pixels never change.
 */
export const ClickSelectRequestSchema = ClickSelectTargetSchema.extend({
  mode: z.enum(SELECTION_MODES).default('add'),
  strength: StrengthSchema,
})
export type ClickSelectRequest = z.input<typeof ClickSelectRequestSchema>

/** What a browser worked out for such a request: a one-channel PNG the size of the pixel layer's own pixels. */
export const ClickSelectMatteSchema = ClickSelectRequestSchema.extend({
  matte: PictureBase64Schema,
})
export type ClickSelectMatte = z.input<typeof ClickSelectMatteSchema>
