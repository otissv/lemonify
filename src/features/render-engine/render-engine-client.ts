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
import type {
  PixelSource,
  Pixels,
  TextureSize,
} from '@/features/render-engine/renderer'
import { DAB_NUMBERS } from '@/features/render-engine/stroke-draws'
import type { Surface } from '@/features/render-engine/surface'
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
  /** Gives a canvas of the page for the engine about to start to draw on, moved to the worker; undefined where the page has none to give. */
  pageCanvas?: () => OffscreenCanvas | undefined
  /** Told how big the canvas on the page is, in its own pixels, whenever the engine made it another size. */
  onSurfaceCanvas?: (size: TextureSize) => void
}

/** The pixels of the images a render asks for, by key; the caller of the render hands them over, and the worker closes their bitmaps. */
export type ImageSupply = (
  keys: ReadonlyArray<string>,
) => Promise<ReadonlyMap<string, PixelSource>>

/** How many times one render may ask for images or strokes before it fails: once, and again if the worker freed one while they were on their way. */
const SEND_ROUNDS = 3

/** The most nodes the client remembers sending the strokes or pixels of, the oldest forgotten first: forgetting one only sends them again. */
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
    /** Told once the request is sent to the worker, before its answer comes; a request the worker asks to have sent again with what it lacks is not told of again. */
    sent?: () => void,
  ): Promise<ReadonlyMap<string, ImageBitmap>>
  /**
   * Renders what a surface's pictures need, as `render` does, and shows
   * the surface on the engine's canvas on the page, with no frame read back
   * (decision 41 of the browser preview to-do). The request's targets are
   * the pictures to render; the surface's other pictures are ones the
   * surface shown before has. Gives whether the page's canvas shows it:
   * false when the engine has no canvas on the page, or the surface is
   * bigger than the GPU holds.
   */
  show(
    request: RenderRequest,
    surface: Surface,
    supply?: ImageSupply,
    timed?: (timing: RenderTiming) => void,
    /** Told once the request is sent to the worker, as `render` tells it. */
    sent?: () => void,
  ): Promise<boolean>
  /** Shows nothing on the page's canvas any more. */
  hide(): void
  readPixels(key: string): Promise<Pixels>
}

/** Starts the render worker in this browser, or gives undefined where it has no module workers. */
export function createRenderWorker(): WorkerLike | undefined {
  if (typeof Worker === 'undefined') return undefined
  return new RenderWorker({ name: 'render-engine' })
}

/** What the worker says of its own accord, answering no request. */
type Notice = Extract<
  WorkerReply,
  {
    type:
      | typeof WorkerReplyType.Status
      | typeof WorkerReplyType.CanvasNeeded
      | typeof WorkerReplyType.SurfaceCanvas
  }
>

type Answer = Exclude<WorkerReply, Notice>

/** The answer that ends a drawing: frames, or whether the page's canvas shows it. */
type Drawn = Extract<
  Answer,
  { type: typeof WorkerReplyType.Rendered | typeof WorkerReplyType.Shown }
>

/** The message that asks the worker to draw `request`, under `id`. */
type DrawMessage = (id: number, request: RenderRequest) => WorkerRequest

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

/** The request without the pixels its images carry, but those `send` names: the worker keeps what it drew of the others under their keys. */
function withCarriedPixels(
  request: RenderRequest,
  send: (key: string) => boolean,
): RenderRequest {
  const nodes = request.nodes.map((node) =>
    node.kind === RenderNodeKind.Image &&
    node.source?.kind === PixelSourceKind.Pixels &&
    !send(node.key)
      ? { kind: node.kind, key: node.key }
      : node,
  )
  return { nodes, targets: request.targets }
}

/** The keys of the images whose pixels a request carries. */
function carriedKeys(request: RenderRequest): Set<string> {
  const keys = new Set<string>()
  for (const node of request.nodes) {
    if (
      node.kind === RenderNodeKind.Image &&
      node.source?.kind === PixelSourceKind.Pixels
    )
      keys.add(node.key)
  }
  return keys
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

/** How many series of laid strokes the client remembers the worker's settled dabs of; the oldest is forgotten past it. */
const HELD_SERIES = 64

/**
 * How many settled dabs the worker drew of each series of laid strokes, by
 * the last change of it that it drew, so the next change is sent without
 * them (decision 43): a stroke being drawn then sends only its new dabs at
 * each move of the pen, not every dab of the part under it again. The
 * worker asks for a change whole when it no longer keeps them.
 */
class HeldDabs {
  readonly #bySeries = new Map<string, number>()

  /** The request with each laid stroke sent without the settled dabs the worker has of its series, but those `whole` names. */
  without(
    request: RenderRequest,
    whole: (key: string) => boolean,
  ): RenderRequest {
    const nodes = request.nodes.map((node) => {
      if (node.kind !== RenderNodeKind.Laid || node.draw === undefined) {
        return node
      }
      const held = this.#bySeries.get(node.series) ?? 0
      const settled = node.draw.dabs.length / DAB_NUMBERS
      if (held === 0 || held > settled || whole(node.key)) return node
      const dabs = node.draw.dabs.slice(held * DAB_NUMBERS)
      return { ...node, heldDabs: held, draw: { ...node.draw, dabs } }
    })
    return { nodes, targets: request.targets }
  }

  /** Remembers the settled dabs of each laid stroke the worker drew of `request`, those `sent` carried strokes for. */
  drew(request: RenderRequest, sent: RenderRequest): void {
    const carried = new Set<string>()
    for (const node of sent.nodes) {
      if (node.kind === RenderNodeKind.Laid && node.draw !== undefined) {
        carried.add(node.key)
      }
    }
    for (const node of request.nodes) {
      if (node.kind !== RenderNodeKind.Laid || node.draw === undefined) continue
      if (!carried.has(node.key)) continue
      this.#bySeries.delete(node.series)
      this.#bySeries.set(node.series, node.draw.dabs.length / DAB_NUMBERS)
    }
    for (const oldest of this.#bySeries.keys()) {
      if (this.#bySeries.size <= HELD_SERIES) break
      this.#bySeries.delete(oldest)
    }
  }
}

/** The keys of the nodes whose strokes or carried pixels the worker was sent and drew, oldest first, so a render sends them again only if the worker asks. */
class SentKeys {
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
  const sentStrokes = new SentKeys()
  const sentPixels = new SentKeys()
  const heldDabs = new HeldDabs()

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

  /** Takes what the worker said of its own accord; false for an answer to a request. */
  function noticed(reply: WorkerReply): reply is Notice {
    switch (reply.type) {
      case WorkerReplyType.Status:
        report(reply.status)
        return true
      case WorkerReplyType.SurfaceCanvas:
        options.onSurfaceCanvas?.(reply.size)
        return true
      case WorkerReplyType.CanvasNeeded: {
        const canvas = options.pageCanvas?.()
        worker?.postMessage(
          canvas === undefined
            ? { type: WorkerRequestType.Canvas, id: reply.id }
            : { type: WorkerRequestType.Canvas, id: reply.id, canvas },
          canvas === undefined ? [] : [canvas],
        )
        return true
      }
      default:
        return false
    }
  }

  function handleReply(data: unknown): void {
    const parsed = WorkerReplySchema.safeParse(data)
    if (!parsed.success) return
    const reply = parsed.data
    if (noticed(reply)) return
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

  /**
   * Has the worker draw a request, sending what it asks for until it has
   * drawn it: the images it does not keep, from `supply`, and the strokes
   * it was not sent. Gives the answer that ends the drawing.
   */
  async function drawn(
    request: RenderRequest,
    supply: ImageSupply | undefined,
    message: DrawMessage,
    onSent: (() => void) | undefined,
  ): Promise<Drawn> {
    if (worker === undefined || unavailable) {
      for (const bitmap of requestBitmaps(request)) bitmap.close()
    }
    const strokes = strokesKeys(request)
    const carried = carriedKeys(request)
    let sent = heldDabs.without(
      withStrokes(
        withCarriedPixels(request, (key) => !sentPixels.has(key)),
        (key) => !sentStrokes.has(key),
      ),
      () => false,
    )
    let supplied: ReadonlyMap<string, PixelSource> = new Map()
    for (let round = 1; ; round += 1) {
      const sending = sent
      const answered = ask(
        (id) => message(id, sending),
        movedSources(sending, supplied),
      )
      if (round === 1) onSent?.()
      const reply = await answered
      if (
        reply.type === WorkerReplyType.Rendered ||
        reply.type === WorkerReplyType.Shown
      ) {
        sentStrokes.remember(strokes)
        sentPixels.remember(carried)
        heldDabs.drew(request, sending)
        return reply
      }
      if (reply.type !== WorkerReplyType.Missing) throw unexpected(reply)
      if (round >= SEND_ROUNDS) throw new UnsentNodesError(reply.keys)
      const asked = new Set(reply.keys)
      const images = reply.keys.filter(
        (key) => !strokes.has(key) && !carried.has(key),
      )
      supplied =
        images.length === 0
          ? new Map<string, PixelSource>()
          : await suppliedImages(images, supply)
      sent = heldDabs.without(
        withStrokes(
          withImages(
            withCarriedPixels(
              request,
              (key) => asked.has(key) || !sentPixels.has(key),
            ),
            supplied,
          ),
          (key) => asked.has(key) || !sentStrokes.has(key),
        ),
        (key) => asked.has(key),
      )
    }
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
    async render(request, supply, timed, sent) {
      const began = performance.now()
      const reply = await drawn(
        request,
        supply,
        (id, sending) => ({
          type: WorkerRequestType.Render,
          id,
          request: sending,
        }),
        sent,
      )
      if (reply.type !== WorkerReplyType.Rendered) throw unexpected(reply)
      timed?.({ ...reply.timing, totalMs: performance.now() - began })
      return new Map(reply.frames.map(({ key, frame }) => [key, frame]))
    },
    async show(request, surface, supply, timed, sent) {
      const began = performance.now()
      const reply = await drawn(
        request,
        supply,
        (id, sending) => ({
          type: WorkerRequestType.Show,
          id,
          request: sending,
          surface,
        }),
        sent,
      )
      if (reply.type !== WorkerReplyType.Shown) throw unexpected(reply)
      if (reply.shown) {
        timed?.({ ...reply.timing, totalMs: performance.now() - began })
      }
      return reply.shown
    },
    hide() {
      if (unavailable) return
      worker?.postMessage({ type: WorkerRequestType.Hide }, [])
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
