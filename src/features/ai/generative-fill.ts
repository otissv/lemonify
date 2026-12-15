import { z } from 'zod'

import { ObjectAreaSchema } from '@/features/ai/object-area'
import { MAX_SEED } from '@/lib/ai/generative-fill'

/** The name each fill is saved to the library under. */
export const GENERATIVE_FILL_IMAGE = 'generative-fill.png'
/** What the new pixel layer holding a fill is called (AI tools decision 104). */
export const GENERATIVE_FILL_LAYER_NAME = 'Generative fill'
/** What a fill with no painted area is refused with. */
export const NOTHING_TO_FILL = 'Paint over where to fill.'
/** The longest prompt; CLIP reads only its first 75 tokens anyway. */
export const MAX_PROMPT_LENGTH = 500

export { MAX_SEED }

/** What to paint into the area. */
export const GenerativeFillPromptSchema = z
  .string()
  .trim()
  .min(1, 'Describe what to paint into the area.')
  .max(
    MAX_PROMPT_LENGTH,
    `A prompt is at most ${MAX_PROMPT_LENGTH} characters.`,
  )

/** Which fill of a prompt comes out: the same seed gives the same fill; "Try again" picks another. */
export const SeedSchema = z
  .number()
  .int('A seed is a whole number.')
  .min(0, 'A seed is 0 or more.')
  .max(MAX_SEED, `A seed is at most ${MAX_SEED}.`)

/** A seed for "Try again": any of them, at random. */
export function randomSeed(): number {
  const [word = 0] = crypto.getRandomValues(new Uint32Array(1))
  return word
}

/** The pixel layer generative fill paints on, the area painted with the shared mask tools in the layer's own coordinates, the prompt and the seed, a new one at random unless given (decision 104). */
export const GenerativeFillRequestSchema = z.strictObject({
  documentId: z.string().min(1),
  layerId: z.string().min(1),
  model: z.string().min(1).optional(),
  area: ObjectAreaSchema,
  prompt: GenerativeFillPromptSchema,
  seed: SeedSchema.optional(),
})
export type GenerativeFillRequest = z.input<typeof GenerativeFillRequestSchema>
