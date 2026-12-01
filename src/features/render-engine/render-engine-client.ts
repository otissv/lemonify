import RenderWorker from '@/features/render-engine/render-worker.ts?worker'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import {
  EngineUnavailableError,
  engineErrorFrom,
} from '@/features/render-engine/render-engine-errors'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import type { Pixels, TextureSize } from '@/features/render-engine/renderer'
import {
  WorkerReplySchema,
  WorkerReplyType,
  WorkerRequestType,
  requestBitmaps,
  requestTransfers,
} from '@/features/render-engine/render-worker-protocol'
import type {
  WorkerReply,
  WorkerRequest,
} from '@/features/render-engine/render-worker-protocol'

/** The part of a Worker the client uses, so it can be tested without one. */
export interface WorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: WorkerRequest, transfer: Transferable[]): void
  terminate(): void
}

export interface RenderEngineClientOptions {
  /** Starts the render worker, or gives undefined where the browser has no workers. */
  createWorker: () => WorkerLike | undefined
  onStatus: (status: EngineStatus) => void
}

/** The editor's side of the render worker. */
export interface RenderEngineClient {
  start(): void
  stop(): void
  /** Renders the target and what it needs that is not cached; the request's images are moved to the worker, which closes its bitmaps. */
  render(request: RenderRequest): Promise<TextureSize>
  readPixels(key: string): Promise<Pixels>
  /** A rendered picture as a frame to draw; the caller closes it. */
  frame(key: string): Promise<ImageBitmap>
}

/** Starts the render worker in this browser, or gives undefined where it has no module workers. */
export function createRenderWorker(): WorkerLike | undefined {
  if (typeof Worker === 'undefined') return undefined
  return new RenderWorker({ name: 'render-engine' })
}

type Answer = Exclude<WorkerReply, { type: typeof WorkerReplyType.Status }>

interface Waiting {
  settle: (reply: Answer) => void
  fail: (error: Error) => void
}

/**
 * Talks to the render worker: starts it, sends it requests by id and settles
 * each when its answer comes. When the browser has no workers, or the worker
 * breaks, the canvas falls back to the server previews (decision 13) and
 * everything waiting fails.
 */
export function createRenderEngineClient(
  options: RenderEngineClientOptions,
): RenderEngineClient {
  let worker: WorkerLike | undefined
  let unavailable = false
  let reported: EngineStatus | undefined
  let nextId = 0
  const waiting = new Map<number, Waiting>()

  function report(status: EngineStatus): void {
    if (status === reported) return
    reported = status
    options.onStatus(status)
  }

  function failAll(reason: string): void {
    for (const entry of waiting.values())
      entry.fail(new EngineUnavailableError(reason))
    waiting.clear()
  }

  function shutDown(reason: string): void {
    worker?.terminate()
    worker = undefined
    unavailable = true
    failAll(reason)
  }

  function handleReply(data: unknown): void {
    const parsed = WorkerReplySchema.safeParse(data)
    if (!parsed.success) return
    const reply = parsed.data
    if (reply.type === WorkerReplyType.Status) {
      report(reply.status)
      return
    }
    const entry = waiting.get(reply.id)
    if (entry === undefined) {
      if (reply.type === WorkerReplyType.Frame) reply.frame.close()
      return
    }
    waiting.delete(reply.id)
    entry.settle(reply)
  }

  function ask(
    message: (id: number) => WorkerRequest,
    transfer: Transferable[] = [],
  ): Promise<Answer> {
    const running = worker
    if (running === undefined || unavailable) {
      return Promise.reject(
        new EngineUnavailableError('No browser engine is running.'),
      )
    }
    const id = nextId
    nextId += 1
    return new Promise<Answer>((resolve, reject) => {
      waiting.set(id, {
        settle: (reply) => {
          if (reply.type === WorkerReplyType.Failed) {
            reject(engineErrorFrom(reply.error.name, reply.error.message))
            return
          }
          resolve(reply)
        },
        fail: reject,
      })
      running.postMessage(message(id), transfer)
    })
  }

  return {
    start() {
      if (worker !== undefined || unavailable) return
      worker = options.createWorker()
      if (worker === undefined) {
        unavailable = true
        report(EngineStatus.Server)
        return
      }
      worker.onmessage = (event) => {
        handleReply(event.data)
      }
      worker.onerror = () => {
        shutDown('The render worker stopped.')
        report(EngineStatus.Server)
      }
      report(EngineStatus.Starting)
      worker.postMessage({ type: WorkerRequestType.Start }, [])
    },
    stop() {
      worker?.postMessage({ type: WorkerRequestType.Stop }, [])
      shutDown('The browser engine was stopped.')
    },
    async render(request) {
      if (worker === undefined || unavailable) {
        for (const bitmap of requestBitmaps(request)) bitmap.close()
      }
      const reply = await ask(
        (id) => ({ type: WorkerRequestType.Render, id, request }),
        requestTransfers(request),
      )
      if (reply.type !== WorkerReplyType.Rendered) throw unexpected(reply)
      return reply.size
    },
    async readPixels(key) {
      const reply = await ask((id) => ({
        type: WorkerRequestType.ReadPixels,
        id,
        key,
      }))
      if (reply.type !== WorkerReplyType.Pixels) throw unexpected(reply)
      return reply.pixels
    },
    async frame(key) {
      const reply = await ask((id) => ({
        type: WorkerRequestType.Frame,
        id,
        key,
      }))
      if (reply.type !== WorkerReplyType.Frame) throw unexpected(reply)
      return reply.frame
    },
  }
}

function unexpected(reply: Answer): Error {
  if (reply.type === WorkerReplyType.Frame) reply.frame.close()
  return engineErrorFrom(
    'RenderEngineError',
    `The render worker answered with ${reply.type}.`,
  )
}
