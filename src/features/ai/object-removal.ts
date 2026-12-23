import { z } from 'zod'

import { ObjectAreaSchema } from '@/features/ai/object-area'
import { PictureBase64Schema } from '@/features/ai/picture-base64'

/** The name each fill is saved to the library under (AI tools decision 19). */
export const OBJECT_REMOVAL_IMAGE = 'object-removal.png'
/** What the new pixel layer holding a fill is called. */
export const OBJECT_REMOVAL_LAYER_NAME = 'Object removal'

/** The pixel layer Object removal works on, and the model it runs, the catalogue's first unless named. */
export const ObjectRemovalTargetSchema = z.strictObject({
  documentId: z.string().min(1),
  layerId: z.string().min(1),
  model: z.string().min(1).optional(),
})
export type ObjectRemovalTarget = z.output<typeof ObjectRemovalTargetSchema>

/** What Object removal fills on that layer: strokes and rectangles in the layer's own coordinates (decision 18). */
export const ObjectRemovalRequestSchema = ObjectRemovalTargetSchema.extend({
  area: ObjectAreaSchema,
})
export type ObjectRemovalRequest = z.input<typeof ObjectRemovalRequestSchema>

/** What a browser filled for such a request: an RGBA PNG of the crop around the area. */
export const ObjectRemovalFillSchema = ObjectRemovalRequestSchema.extend({
  fill: PictureBase64Schema,
})
export type ObjectRemovalFill = z.input<typeof ObjectRemovalFillSchema>
