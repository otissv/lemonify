import { z } from 'zod'

/** The most bytes of a PNG the browser sends or is sent, as base64. */
const MAX_PICTURE_BASE64 = 200 * 1024 * 1024

/** A PNG sent between the browser and the server as base64, as the AI tools that run in the browser do (AI tools decision 7). */
export const PictureBase64Schema = z
  .string()
  .min(1)
  .max(MAX_PICTURE_BASE64)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'That is not base64.')

/** A pixel layer's own pixels, and where they start in the layer's coordinates. */
export const placedPictureSchema = z.object({
  /** An RGBA PNG in base64. */
  picture: z.string(),
  left: z.number(),
  top: z.number(),
})
export type PlacedPicture = z.infer<typeof placedPictureSchema>
