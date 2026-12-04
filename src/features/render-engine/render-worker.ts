import { EngineHost } from '@/features/render-engine/engine-host'
import type { HostTiming } from '@/features/render-engine/engine-host'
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
 * whenever that changes. Each engine it starts asks the editor for a canvas
 * of the page first, and draws on that one when it gets it, so pictures can
 * be shown without being read back (decision 41 of the browser preview
 * to-do).
 */

function reply(message: WorkerReply, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer })
}

/** The asks for a canvas of the page the editor has not answered yet, by id. */
const canvasAsks = new Map<
  number,
  (canvas: OffscreenCanvas | undefined) => void
>()
let nextCanvasAsk = 0

/** Asks the editor for a canvas of the page, which it answers with one moved here, or with none. */
function pageCanvas(): Promise<OffscreenCanvas | undefined> {
  const id = nextCanvasAsk
  nextCanvasAsk += 1
  return new Promise((resolve) => {
    canvasAsks.set(id, resolve)
    reply({ type: WorkerReplyType.CanvasNeeded, id })
  })
}

const host = new EngineHost({
  factories: ENGINE_FACTORIES,
  onStatus: (status) => {
    reply({ type: WorkerReplyType.Status, status })
  },
  pageCanvas,
  onSurfaceCanvas: (size) => {
    reply({ type: WorkerReplyType.SurfaceCanvas, size })
  },
})

function failed(id: number, error: unknown): void {
  const { name, message } =
    error instanceof Error ? error : { name: 'Error', message: String(error) }
  reply({ type: WorkerReplyType.Failed, id, error: { name, message } })
}

type DrawMessage = Extract<
  WorkerRequest,
  { type: typeof WorkerRequestType.Render | typeof WorkerRequestType.Show }
>

/** Renders a request, for frames or onto the page's canvas, and answers with what it made, or with the keys of what it was not sent. Its bitmaps are closed either way. */
async function draw(message: DrawMessage, received: number): Promise<void> {
  const { id, request } = message
  const timing = {
    checkMs: performance.now() - received,
    drawMs: 0,
    presentMs: 0,
  }
  const timed = (took: HostTiming): void => {
    timing.drawMs = took.drawMs
    timing.presentMs = took.presentMs
  }
  try {
    if (message.type === WorkerRequestType.Show) {
      const shown = await host.show(request, message.surface, timed)
      reply({ type: WorkerReplyType.Shown, id, shown, timing })
      return
    }
    const rendered = await host.render(request, timed)
    const frames = [...rendered].map(([key, frame]) => ({ key, frame }))
    reply({ type: WorkerReplyType.Rendered, id, frames, timing }, [
      ...rendered.values(),
    ])
  } catch (error) {
    if (!(error instanceof UnsentNodesError)) throw error
    reply({ type: WorkerReplyType.Missing, id, keys: [...error.keys] })
  } finally {
    for (const bitmap of requestBitmaps(request)) bitmap.close()
  }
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
    case WorkerRequestType.Hide:
      host.hide()
      return
    case WorkerRequestType.Canvas: {
      const asked = canvasAsks.get(message.id)
      canvasAsks.delete(message.id)
      asked?.(message.canvas)
      return
    }
    case WorkerRequestType.Render:
    case WorkerRequestType.Show:
      await draw(message, received)
      return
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

/** Closes any bitmap in a message it could not read, and fails the request if it has an id, so nothing waits for it; an unreadable answer to an ask for a canvas counts as none. */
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
  if (typeof data.id !== 'number') return
  if (data.type === WorkerRequestType.Canvas) {
    canvasAsks.get(data.id)?.(undefined)
    canvasAsks.delete(data.id)
    return
  }
  failed(
    data.id,
    new RenderPlanError('The render worker could not read the request.'),
  )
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
    if ('id' in message && message.type !== WorkerRequestType.Canvas)
      failed(message.id, error)
  })
})
