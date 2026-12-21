import { z } from 'zod'

export const LutTileRequestType = {
  /** Reads the picture the LUTs are shown on. */
  Sample: 'sample',
  /** Shows the sample through one LUT. */
  Render: 'render',
  /** The caller no longer wants a render. */
  Cancel: 'cancel',
} as const

export const LutTileReplyType = {
  Sampled: 'sampled',
  Rendered: 'rendered',
  Failed: 'failed',
} as const

const IdSchema = z.number().int().nonnegative()

export const LutTileRequestSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal(LutTileRequestType.Sample),
    id: IdSchema,
    url: z.string().min(1),
  }),
  z.object({
    type: z.literal(LutTileRequestType.Render),
    id: IdSchema,
    path: z.string().min(1),
  }),
  z.object({ type: z.literal(LutTileRequestType.Cancel), id: IdSchema }),
])

export const LutTileReplySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(LutTileReplyType.Sampled), id: IdSchema }),
  z.object({
    type: z.literal(LutTileReplyType.Rendered),
    id: IdSchema,
    /** The RGBA pixels of the sample through the LUT. */
    pixels: z.instanceof(ArrayBuffer),
  }),
  z.object({
    type: z.literal(LutTileReplyType.Failed),
    id: IdSchema,
    message: z.string(),
  }),
])

export type LutTileRequest = z.infer<typeof LutTileRequestSchema>
export type LutTileReply = z.infer<typeof LutTileReplySchema>
