import { z } from 'zod'

import { SelectionSchema } from '@/features/painting/selection'
import { StrokeClipSchema } from '@/features/painting/stroke'

/** What a mask view shows: a step's own mask, or a pixel layer's selection as Quick Mask shows it. */
export const MASK_VIEW_OF = ['mask', 'selection'] as const
export type MaskViewOf = (typeof MASK_VIEW_OF)[number]

/** The longest side the server draws an outline or a mask at, in pixels. */
export const MAX_DRAWN_SIDE = 4096

/** Which part of a mask's space is drawn, and how large. */
const drawnPart = {
  clip: StrokeClipSchema,
  longestSide: z.number().int().min(1).max(MAX_DRAWN_SIDE),
}

/** The edge of a selection, drawn for the screen. */
export const outlineRequestSchema = z.strictObject({
  selection: SelectionSchema,
  ...drawnPart,
})
export type OutlineRequest = z.input<typeof outlineRequestSchema>

/** A mask's greys, drawn for the screen. */
export const maskViewRequestSchema = z.strictObject({
  of: z.enum(MASK_VIEW_OF),
  ...drawnPart,
})
export type MaskViewRequest = z.input<typeof maskViewRequestSchema>

/** What the server draws of a selection's edge or a mask only it can read (masks decision 16 and section 6): where it lies at `scale`, and the picture. */
export const drawnMaskSchema = z.object({
  box: z.object({
    left: z.number(),
    top: z.number(),
    right: z.number(),
    bottom: z.number(),
  }),
  scale: z.number(),
  width: z.number(),
  height: z.number(),
  /** A PNG in base64. */
  png: z.string(),
})
export type DrawnMask = z.infer<typeof drawnMaskSchema>
