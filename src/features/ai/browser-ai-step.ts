import { z } from 'zod'

import type { aiToolSchema } from '@/features/ai/ai-tools'

/** An AI step's tool and its settings, which say how the browser works the step out. */
export type AiStepTool = z.output<
  ReturnType<typeof aiToolSchema<Record<never, never>>>
>

/** Which AI step's picture the browser asks for, to work the step out itself (AI tools decision 38). */
export const AiStepPictureRequestSchema = z.strictObject({
  documentId: z.string().min(1),
  stepId: z.string().min(1),
})
export type AiStepPictureRequest = z.output<typeof AiStepPictureRequestSchema>

/** A result worked out in the browser, with the key of the picture it was worked out from. */
export const AiStepResultSaveSchema = AiStepPictureRequestSchema.extend({
  key: z.string().regex(/^[0-9a-f]{64}$/),
})
export type AiStepResultSave = z.output<typeof AiStepResultSaveSchema>
