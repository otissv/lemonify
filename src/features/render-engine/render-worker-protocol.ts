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
  TextureSizeSchema,
} from '@/features/render-engine/renderer'
import { SurfaceSchema } from '@/features/render-engine/surface'

export const WorkerRequestType = {
  Start: 'start',
  Render: 'render',
  ReadPixels: 'read-pixels',
  /** Renders pictures and shows them on the engine's canvas on the page, reading nothing back. */
  Show: 'show',
  /** Shows nothing on the page's canvas any more. */
  Hide: 'hide',
  /** The answer to `CanvasNeeded`: a canvas of the page, moved to the worker, or none. */
  Canvas: 'canvas',
  Stop: 'stop',
} as const

export const WorkerReplyType = {
  Status: 'status',
  Rendered: 'rendered',
  /** The answer to `Show`: whether the page's canvas shows the surface. */
  Shown: 'shown',
  Pixels: 'pixels',
  /** An engine is about to start and asks for a canvas of the page to draw on. */
  CanvasNeeded: 'canvas-needed',
  /** How big the canvas on the page is now, in its own pixels. */
  SurfaceCanvas: 'surface-canvas',
  /** The render needs images it was not sent; the client sends the request again with them. */
  Missing: 'missing',
  Failed: 'failed',
} as const

const IdSchema = z.number().int().nonnegative()

const FrameSchema = z.custom<ImageBitmap>(
  (value) => typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap,
  'Not an ImageBitmap.',
)

const PageCanvasSchema = z.custom<OffscreenCanvas>(
  (value) =>
    typeof OffscreenCanvas !== 'undefined' && value instanceof OffscreenCanvas,
  'Not an OffscreenCanvas.',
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
  z.object({
    type: z.literal(WorkerRequestType.Show),
    id: IdSchema,
    /** What the surface's pictures need that the worker may not keep; its targets are the pictures to render. */
    request: RenderRequestSchema,
    surface: SurfaceSchema,
  }),
  z.object({ type: z.literal(WorkerRequestType.Hide) }),
  z.object({
    type: z.literal(WorkerRequestType.Canvas),
    /** The id of the `CanvasNeeded` it answers. */
    id: IdSchema,
    canvas: PageCanvasSchema.optional(),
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
    type: z.literal(WorkerReplyType.Shown),
    id: IdSchema,
    shown: z.boolean(),
    timing: WorkerTimingSchema,
  }),
  z.object({
    type: z.literal(WorkerReplyType.Pixels),
    id: IdSchema,
    pixels: PixelsSchema,
  }),
  z.object({
    type: z.literal(WorkerReplyType.CanvasNeeded),
    /** Names the ask among the worker's, not a request of the editor's. */
    id: IdSchema,
  }),
  z.object({
    type: z.literal(WorkerReplyType.SurfaceCanvas),
    size: TextureSizeSchema,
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
