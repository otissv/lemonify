import { z } from 'zod'

import { TextureSizeSchema } from '@/features/render-engine/renderer'

const PlaceSchema = z.object({
  /** The plan key of the picture shown there. */
  key: z.string().min(1),
  left: z.number().int().nonnegative(),
  top: z.number().int().nonnegative(),
})

/**
 * What the engine's canvas on the page shows (decision 41 of the browser
 * preview to-do): pictures the engine rendered, each by its key, at its
 * place from the top left corner of a surface of this size. The page lays
 * the canvas over that part of the picture, so a frame reaches the screen
 * without being read back.
 */
export const SurfaceSchema = TextureSizeSchema.extend({
  places: z.array(PlaceSchema).min(1).readonly(),
})

export type SurfacePlace = z.infer<typeof PlaceSchema>
export type Surface = z.infer<typeof SurfaceSchema>
