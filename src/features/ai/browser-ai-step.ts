import { z } from 'zod'

import { PictureBase64Schema } from '@/features/ai/picture-base64'

/** A result of an AI step worked out in the browser, as a PNG, with the key of the picture it was worked out from (AI tools decision 38). */
export const AiStepResultSaveSchema = z.strictObject({
  documentId: z.string().min(1),
  stepId: z.string().min(1),
  key: z.string().regex(/^[0-9a-f]{64}$/),
  result: PictureBase64Schema,
})
export type AiStepResultSave = z.input<typeof AiStepResultSaveSchema>

/** The picture before an AI step, for a browser to work the step out from. */
export const aiStepPictureSchema = z.object({
  /** A PNG in base64. */
  picture: z.string(),
  /** Names the picture and the step's settings; it goes back with the result. */
  key: z.string(),
})
export type AiStepPicture = z.infer<typeof aiStepPictureSchema>

export const keptResultSchema = z.object({ resultId: z.string() })
export type KeptResult = z.infer<typeof keptResultSchema>
