import RenderWorker from '@/features/render-engine/render-worker.ts?worker'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import {
  EngineUnavailableError,
  UnsentNodesError,
  engineErrorFrom,
} from '@/features/render-engine/render-engine-errors'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type {
  RenderNode,
  RenderRequest,
} from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import type { PixelSource, Pixels } from '@/features/render-engine/renderer'
import {
  WorkerReplySchema,
  WorkerReplyType,
  WorkerRequestType,
  requestBitmaps,
} from '@/features/render-engine/render-worker-protocol'
import type {
  WorkerReply,
  WorkerRequest,
  WorkerTiming,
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

/** The pixels of the images a render asks for, by key; the caller of the render hands them over, and the worker closes their bitmaps. */
export type ImageSupply = (
  keys: ReadonlyArray<string>,
) => Promise<ReadonlyMap<string, PixelSource>>

/** How many times one render may ask for images or strokes before it fails: once, and again if the worker freed one while they were on their way. */
const SEND_ROUNDS = 3

/** The most strokes nodes the client remembers sending, the oldest forgotten first: forgetting one only sends its strokes again. */
const REMEMBERED_STROKES = 4096

/** How long a render took: the worker's part, and all of it from when it was asked for until its frames came back, in milliseconds. */
export interface RenderTiming extends WorkerTiming {
  totalMs: number
}

/** The editor's side of the render worker. */
export interface RenderEngineClient {
  start(): void
  stop(): void
  /**
   * Renders the targets and what they need that is not cached, and gives a
   * frame of each target to draw, by its key; the caller closes them. The
   * request's bitmaps are moved to the worker, which closes them; the pixels
   * it carries are copied, and sent again if the worker asks for others.
   * An image sent without pixels is given by `supply` only when the worker
   * does not keep it already. The strokes of a strokes node are sent with
   * the first render that needs them, and again only if the worker asks.
   * `timed` is told how long the render took, once it is done.
   */
  render(
    request: RenderRequest,
    supply?: ImageSupply,
    timed?: (timing: RenderTiming) => void,
  ): Promise<ReadonlyMap<string, ImageBitmap>>
  readPixels(key: string): Promise<Pixels>
}

/** Starts the render worker in this browser, or gives undefined where it has no module workers. */
export function createRenderWorker(): WorkerLike | undefined {
  if (typeof Worker === 'undefined') return undefined
  return new RenderWorker({ name: 'render-engine' })
}

type Answer = Exclude<WorkerReply, { type: typeof WorkerReplyType.Status }>

function closeBitmaps(sources: Iterable<PixelSource>): void {
  for (const source of sources) {
    if (source.kind === PixelSourceKind.Bitmap) source.bitmap.close()
  }
}

/** The request with the pixels it carries and the given images' pixels, and none for its bitmaps, which were moved with an earlier send. */
function withImages(
  request: RenderRequest,
  sources: ReadonlyMap<string, PixelSource>,
): RenderRequest {
  const nodes: RenderNode[] = []
  for (const node of request.nodes) {
    if (node.kind !== RenderNodeKind.Image) {
      nodes.push(node)
      continue
    }
    const source =
      sources.get(node.key) ??
      (node.source?.kind === PixelSourceKind.Pixels ? node.source : undefined)
    nodes.push(
      source === undefined
        ? { kind: node.kind, key: node.key }
        : { kind: node.kind, key: node.key, source },
    )
  }
  return { nodes, targets: request.targets }
}

/** The node without its strokes, for a node that has them. */
function withoutStrokes(node: RenderNode): RenderNode {
  if (node.kind === RenderNodeKind.Strokes) {
    const { draws: _draws, ...unsent } = node
    return unsent
  }
  if (node.kind === RenderNodeKind.Laid) {
    const { draw: _draw, ...unsent } = node
    return unsent
  }
  return node
}

/** The request with the strokes of the nodes `send` names, and none for the rest, which the worker keeps what they drew of. */
function withStrokes(
  request: RenderRequest,
  send: (key: string) => boolean,
): RenderRequest {
  const nodes = request.nodes.map((node) =>
    send(node.key) ? node : withoutStrokes(node),
  )
  return { nodes, targets: request.targets }
}

/** The keys of the nodes that carry strokes: strokes and laid nodes. */
function strokesKeys(request: RenderRequest): Set<string> {
  const keys = new Set<string>()
  for (const node of request.nodes) {
    if (
      node.kind === RenderNodeKind.Strokes ||
      node.kind === RenderNodeKind.Laid
    )
      keys.add(node.key)
  }
  return keys
}

/**
 * What a send moves to the worker: every bitmap, which the worker closes,
 * and the pixels of the images `supplied` gave. The pixels a request
 * carries itself are copied, so they can be sent again when the worker asks
 * for other images first.
 */
function movedSources(
  request: RenderRequest,
  supplied: ReadonlyMap<string, PixelSource>,
): Transferable[] {
  const moved = new Set<Transferable>()
  for (const node of request.nodes) {
    if (node.kind !== RenderNodeKind.Image || node.source === undefined)
      continue
    if (node.source.kind === PixelSourceKind.Bitmap) {
      moved.add(node.source.bitmap)
      continue
    }
    const { buffer } = node.source.pixels.data
    if (supplied.has(node.key) && buffer instanceof ArrayBuffer)
      moved.add(buffer)
  }
  return [...moved]
}

/** The keys of the strokes nodes whose strokes the worker was sent and drew, oldest first, so a render sends them again only if the worker asks. */
class SentStrokes {
  readonly #keys = new Set<string>()

  has(key: string): boolean {
    return this.#keys.has(key)
  }

  remember(keys: Iterable<string>): void {
    for (const key of keys) {
      this.#keys.delete(key)
      this.#keys.add(key)
    }
    for (const oldest of this.#keys) {
      if (this.#keys.size <= REMEMBERED_STROKES) break
      this.#keys.delete(oldest)
    }
  }
}

/** The images the worker asked for, all of them, or a UnsentNodesError naming those no one gave. */
async function suppliedImages(
  keys: ReadonlyArray<string>,
  supply: ImageSupply | undefined,
): Promise<ReadonlyMap<string, PixelSource>> {
  if (supply === undefined) throw new UnsentNodesError(keys)
  const sources = await supply(keys)
  const absent = keys.filter((key) => !sources.has(key))
  if (absent.length > 0) {
    closeBitmaps(sources.values())
    throw new UnsentNodesError(absent)
  }
  return sources
}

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
  const sentStrokes = new SentStrokes()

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
      closeFrames(reply)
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
    async render(request, supply, timed) {
      const began = performance.now()
      if (worker === undefined || unavailable) {
        for (const bitmap of requestBitmaps(request)) bitmap.close()
      }
      const strokes = strokesKeys(request)
      let sent = withStrokes(request, (key) => !sentStrokes.has(key))
      let supplied: ReadonlyMap<string, PixelSource> = new Map()
      for (let round = 1; ; round += 1) {
        const message = sent
        const reply = await ask(
          (id) => ({ type: WorkerRequestType.Render, id, request: message }),
          movedSources(message, supplied),
        )
        if (reply.type === WorkerReplyType.Rendered) {
          sentStrokes.remember(strokes)
          timed?.({ ...reply.timing, totalMs: performance.now() - began })
          return new Map(reply.frames.map(({ key, frame }) => [key, frame]))
        }
        if (reply.type !== WorkerReplyType.Missing) throw unexpected(reply)
        if (round >= SEND_ROUNDS) throw new UnsentNodesError(reply.keys)
        const asked = new Set(reply.keys)
        const images = reply.keys.filter((key) => !strokes.has(key))
        supplied =
          images.length === 0
            ? new Map<string, PixelSource>()
            : await suppliedImages(images, supply)
        sent = withStrokes(
          withImages(request, supplied),
          (key) => asked.has(key) || !sentStrokes.has(key),
        )
      }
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
  }
}

/** Closes the frames of a reply nobody will take. */
function closeFrames(reply: Answer): void {
  if (reply.type !== WorkerReplyType.Rendered) return
  for (const { frame } of reply.frames) frame.close()
}

function unexpected(reply: Answer): Error {
  closeFrames(reply)
  return engineErrorFrom(
    'RenderEngineError',
    `The render worker answered with ${reply.type}.`,
  )
}
