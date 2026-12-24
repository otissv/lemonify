import { z } from 'zod'

import { namedItemSchema } from '@/features/pipeline/named-item'

/** What uses a LUT, by the name it has now: a document, a workflow, or another LUT whose recipe does. */
export const lutUserSchema = namedItemSchema.extend({
  kind: z.enum([...namedItemSchema.shape.kind.options, 'lut']),
})
export type LutUser = z.infer<typeof lutUserSchema>
