import { z } from 'zod'

import {
  SELECTION_MODES,
  StrengthSchema,
} from '@/features/painting/selection-modes'

/** The name Remove background's mattes are saved to the library under. */
export const REMOVE_BACKGROUND_IMAGE = 'remove-background.png'

/**
 * Remove background on a step's mask (AI tools decisions 1 and 5): the
 * matte of pixel layer `fromId` (the step itself when it is a pixel layer)
 * is added to step `stepId`'s mask, which it is given when it has none.
 * The original pixels stay, and the mask tools can correct the result.
 */
export const RemoveBackgroundRequestSchema = z.strictObject({
  documentId: z.string().min(1),
  stepId: z.string().min(1),
  fromId: z.string().min(1).optional(),
  /** A model from the ONNX catalogue; its first when left out. */
  model: z.string().min(1).optional(),
  mode: z.enum(SELECTION_MODES).default('add'),
  strength: StrengthSchema,
})
export type RemoveBackgroundRequest = z.input<
  typeof RemoveBackgroundRequestSchema
>
