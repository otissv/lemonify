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

/** The images of a request, moved to the worker rather than copied. */
export function requestTransfers(request: RenderRequest): Transferable[] {
  const transfers = new Set<Transferable>()
  for (const node of request.nodes) {
    if (node.kind !== RenderNodeKind.Image || node.source === undefined)
      continue
    if (node.source.kind === PixelSourceKind.Bitmap) {
      transfers.add(node.source.bitmap)
      continue
    }
    const { buffer } = node.source.pixels.data
    if (buffer instanceof ArrayBuffer) transfers.add(buffer)
  }
  return [...transfers]
}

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
