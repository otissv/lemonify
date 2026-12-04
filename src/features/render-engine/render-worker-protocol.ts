import { z } from 'zod'

import { EngineStatus } from '@/features/render-engine/engine-kind'
import {
  RenderNodeKind,
  RenderRequestSchema,
} from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import {
  PixelSourceKind,
  PixelsSchema,
} from '@/features/render-engine/renderer'

export const WorkerRequestType = {
  Start: 'start',
  Render: 'render',
  ReadPixels: 'read-pixels',
  Stop: 'stop',
} as const

export const WorkerReplyType = {
  Status: 'status',
  Rendered: 'rendered',
  Pixels: 'pixels',
  /** The render needs images it was not sent; the client sends the request again with them. */
  Missing: 'missing',
  Failed: 'failed',
} as const

const IdSchema = z.number().int().nonnegative()

const FrameSchema = z.custom<ImageBitmap>(
  (value) => typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap,
  'Not an ImageBitmap.',
)

const MillisecondsSchema = z.number().nonnegative()

/** How long the worker's part of a render took, in milliseconds. */
export const WorkerTimingSchema = z.object({
  /** Reading and checking the request it was sent. */
  checkMs: MillisecondsSchema,
  /** Giving the GPU every pass of the pictures not kept already. */
  drawMs: MillisecondsSchema,
  /** Presenting the targets: the GPU finishing those passes, and the frames read back from its canvas. */
  presentMs: MillisecondsSchema,
})

/** What the editor asks of the render worker. */
export const WorkerRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(WorkerRequestType.Start) }),
  z.object({
    type: z.literal(WorkerRequestType.Render),
    id: IdSchema,
    request: RenderRequestSchema,
  }),
  z.object({
    type: z.literal(WorkerRequestType.ReadPixels),
    id: IdSchema,
    key: z.string(),
  }),
  z.object({ type: z.literal(WorkerRequestType.Stop) }),
])

/** What the render worker answers. */
export const WorkerReplySchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal(WorkerReplyType.Status),
    status: z.enum(EngineStatus),
  }),
  z.object({
    type: z.literal(WorkerReplyType.Rendered),
    id: IdSchema,
    /** A frame of each target, by its key, moved to the editor. */
    frames: z.array(z.object({ key: z.string(), frame: FrameSchema })),
    timing: WorkerTimingSchema,
  }),
  z.object({
    type: z.literal(WorkerReplyType.Pixels),
    id: IdSchema,
    pixels: PixelsSchema,
  }),
  z.object({
    type: z.literal(WorkerReplyType.Missing),
    id: IdSchema,
    keys: z.array(z.string()).min(1),
  }),
  z.object({
    type: z.literal(WorkerReplyType.Failed),
    id: IdSchema,
    error: z.object({ name: z.string(), message: z.string() }),
  }),
])

export type WorkerRequest = z.infer<typeof WorkerRequestSchema>
export type WorkerReply = z.infer<typeof WorkerReplySchema>
export type WorkerTiming = z.infer<typeof WorkerTimingSchema>

/** The bitmaps of a request, which the worker closes once the render is done. */
export function requestBitmaps(request: RenderRequest): ImageBitmap[] {
  const bitmaps: ImageBitmap[] = []
  for (const node of request.nodes) {
    if (
      node.kind === RenderNodeKind.Image &&
      node.source?.kind === PixelSourceKind.Bitmap
    ) {
      bitmaps.push(node.source.bitmap)
    }
  }
  return bitmaps
}
