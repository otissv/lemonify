import { EngineHost } from '@/features/render-engine/engine-host'
import { ENGINE_FACTORIES } from '@/features/render-engine/engine-factories'
import {
  UnsentNodesError,
  RenderPlanError,
} from '@/features/render-engine/render-engine-errors'
import {
  WorkerReplyType,
  WorkerRequestSchema,
  WorkerRequestType,
  requestBitmaps,
} from '@/features/render-engine/render-worker-protocol'
import type {
  WorkerReply,
  WorkerRequest,
} from '@/features/render-engine/render-worker-protocol'

/**
 * The render worker: runs the browser engine off the main thread, on an
 * OffscreenCanvas of its own, so rendering never holds up the pointer while
 * painting. It answers each request by its id and reports which engine runs
 * whenever that changes.
 */

function reply(message: WorkerReply, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer })
}

const host = new EngineHost({
  factories: ENGINE_FACTORIES,
  onStatus: (status) => {
    reply({ type: WorkerReplyType.Status, status })
  },
})

function failed(id: number, error: unknown): void {
  const { name, message } =
    error instanceof Error ? error : { name: 'Error', message: String(error) }
  reply({ type: WorkerReplyType.Failed, id, error: { name, message } })
}

/** Answers a request the worker began reading at `received`, in `performance.now()` milliseconds. */
async function answer(message: WorkerRequest, received: number): Promise<void> {
  switch (message.type) {
    case WorkerRequestType.Start:
      await host.start()
      return
    case WorkerRequestType.Stop:
      host.stop()
      return
    case WorkerRequestType.Render: {
      try {
        const timing = {
          checkMs: performance.now() - received,
          drawMs: 0,
          presentMs: 0,
        }
        const rendered = await host.render(message.request, (took) => {
          timing.drawMs = took.drawMs
          timing.presentMs = took.presentMs
        })
        const frames = [...rendered].map(([key, frame]) => ({ key, frame }))
        reply(
          { type: WorkerReplyType.Rendered, id: message.id, frames, timing },
          [...rendered.values()],
        )
      } catch (error) {
        if (!(error instanceof UnsentNodesError)) throw error
        reply({
          type: WorkerReplyType.Missing,
          id: message.id,
          keys: [...error.keys],
        })
      } finally {
        for (const bitmap of requestBitmaps(message.request)) bitmap.close()
      }
      return
    }
    case WorkerRequestType.ReadPixels: {
      const pixels = await host.readPixels(message.key)
      const { buffer } = pixels.data
      reply(
        { type: WorkerReplyType.Pixels, id: message.id, pixels },
        buffer instanceof ArrayBuffer ? [buffer] : [],
      )
      return
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Closes any bitmap in a message it could not read, and fails the request if it has an id, so nothing waits for it. */
function refuse(data: unknown): void {
  if (!isRecord(data)) return
  const request = data.request
  const nodes =
    isRecord(request) && Array.isArray(request.nodes) ? request.nodes : []
  for (const node of nodes) {
    const source = isRecord(node) ? node.source : undefined
    const bitmap = isRecord(source) ? source.bitmap : undefined
    if (bitmap instanceof ImageBitmap) bitmap.close()
  }
  if (typeof data.id === 'number') {
    failed(
      data.id,
      new RenderPlanError('The render worker could not read the request.'),
    )
  }
}

self.addEventListener('message', (event: MessageEvent<unknown>) => {
  const received = performance.now()
  const parsed = WorkerRequestSchema.safeParse(event.data)
  if (!parsed.success) {
    refuse(event.data)
    return
  }
  const message = parsed.data
  answer(message, received).catch((error: unknown) => {
    if ('id' in message) failed(message.id, error)
  })
})
