import {
  LutTileReplySchema,
  LutTileReplyType,
  LutTileRequestType,
} from '@/features/luts/lut-tile-protocol'
import type {
  LutTileReply,
  LutTileRequest,
} from '@/features/luts/lut-tile-protocol'

/** The part of a Worker the client uses, so it can be tested without one. */
export interface LutTileWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: LutTileRequest, transfer?: Transferable[]): void
  terminate(): void
}

/** The LUT pictures cannot be drawn; the message is shown to the person. */
export class LutTileError extends Error {
  override name = 'LutTileError'
}

const NO_WORKERS = 'This browser cannot draw the LUT pictures.'
const BROKEN = 'The LUT pictures could not be drawn.'
const STOPPED = 'The LUT pictures are no longer drawn.'

interface Waiting {
  resolve: (reply: LutTileReply) => void
  reject: (reason: unknown) => void
}

/**
 * Shows LUTs on a picture in a worker, off the page's thread: one picture is
 * read and kept there, and each LUT asked for comes back as the pixels of the
 * picture through it. The worker starts with the first ask.
 */
export class LutTileClient {
  readonly #createWorker: () => LutTileWorkerLike | undefined
  #worker: LutTileWorkerLike | undefined
  #ended: LutTileError | undefined
  #nextId = 0
  readonly #waiting = new Map<number, Waiting>()

  constructor(createWorker: () => LutTileWorkerLike | undefined) {
    this.#createWorker = createWorker
  }

  /** Has the worker read this picture; LUTs asked for after this are shown on it. Resolves when it is read. */
  async setSample(url: string): Promise<void> {
    await this.#ask((id) => ({ type: LutTileRequestType.Sample, id, url }))
  }

  /** The RGBA pixels of the sample through the LUT read at `path`; stops when `signal` aborts. */
  async tile(
    path: string,
    signal: AbortSignal,
  ): Promise<Uint8ClampedArray<ArrayBuffer>> {
    const reply = await this.#ask(
      (id) => ({ type: LutTileRequestType.Render, id, path }),
      signal,
    )
    if (reply.type !== LutTileReplyType.Rendered) throw new LutTileError(BROKEN)
    return new Uint8ClampedArray(reply.pixels)
  }

  /** Stops the worker and fails what waits on it. */
  destroy(): void {
    this.#end(new LutTileError(STOPPED))
  }

  #ask(
    make: (id: number) => LutTileRequest,
    signal?: AbortSignal,
  ): Promise<LutTileReply> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    const worker = this.#start()
    if (worker instanceof LutTileError) return Promise.reject(worker)
    const id = this.#nextId
    this.#nextId += 1
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        if (!this.#waiting.delete(id)) return
        worker.postMessage({ type: LutTileRequestType.Cancel, id })
        reject(signal?.reason)
      }
      const done = (): void => signal?.removeEventListener('abort', onAbort)
      this.#waiting.set(id, {
        resolve: (reply) => {
          done()
          resolve(reply)
        },
        reject: (reason) => {
          done()
          reject(reason)
        },
      })
      signal?.addEventListener('abort', onAbort, { once: true })
      worker.postMessage(make(id))
    })
  }

  #start(): LutTileWorkerLike | LutTileError {
    if (this.#ended !== undefined) return this.#ended
    if (this.#worker !== undefined) return this.#worker
    const worker = this.#createWorker()
    if (worker === undefined) return new LutTileError(NO_WORKERS)
    worker.onmessage = (event) => this.#answer(event.data)
    worker.onerror = () => this.#end(new LutTileError(BROKEN))
    this.#worker = worker
    return worker
  }

  #answer(data: unknown): void {
    const parsed = LutTileReplySchema.safeParse(data)
    if (!parsed.success) {
      this.#end(new LutTileError(BROKEN))
      return
    }
    const reply = parsed.data
    const waiting = this.#waiting.get(reply.id)
    if (waiting === undefined) return
    this.#waiting.delete(reply.id)
    if (reply.type === LutTileReplyType.Failed) {
      waiting.reject(new LutTileError(reply.message))
      return
    }
    waiting.resolve(reply)
  }

  #end(reason: LutTileError): void {
    this.#ended ??= reason
    this.#worker?.terminate()
    this.#worker = undefined
    const waiting = [...this.#waiting.values()]
    this.#waiting.clear()
    for (const each of waiting) each.reject(reason)
  }
}
