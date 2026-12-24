import path from 'node:path'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'

import { AiToolId } from '@/features/ai/ai-tools'
import type { AiCatalogue, WorkerPool } from '@/features/ai/ai-tools'
import type { RealtimeEvent } from '@/features/realtime/realtime-events'
import { pyramidBytes } from '@/lib/images/tile-pyramid'

import { AiCancelledError, AiEngineError } from '../ai/ai-engine.ts'
import type {
  AiBatch,
  AiStepEngine,
  AiProgressListener,
  RunningAi,
} from '../ai/ai-engine.ts'
import type { ActivityEvent } from '@/features/activity/activity'
import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { Actor } from '../domain/actor.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import type { PreviewCopyImage } from '../jobs/job-types.ts'
import type { PreviewCopyRequests } from '../services/preview-copy-service.ts'
import type { NewPictureRequests } from '../services/new-picture-requests.ts'
import type { SearchEngine } from '../ai/search-engine.ts'
import type { CaptionEngine } from '../ai/caption-engine.ts'
import type { TextReadingEngine } from '../ai/text-reading-engine.ts'
import { defaultCaptionModel } from '@/lib/ai/caption-catalogue'
import { defaultSearchModel } from '@/lib/ai/search-catalogue'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { LimitError, UnavailableError, ValidationError } from '../errors.ts'
import type { RateLimiter } from '../limits/rate-limiter.ts'
import { EngineTargetKind } from '../tools/image-engine.ts'
import type {
  EngineOutput,
  EngineRequest,
  ImageEngine,
} from '../tools/image-engine.ts'
import type { ImageInfo, ImageInspector } from '../tools/image-inspector.ts'
import { writePyramid } from '../tools/pyramid-file.ts'
import type { ResultStore } from '../tools/result-store.ts'
import type { SourceStore, StagedUpload } from '../tools/source-store.ts'
import type { PostOutcome, WebhookPost } from '../webhooks/webhook-post.ts'
import type { WorkerExit, WorkerProcess } from '../worker/fork-worker.ts'
import type {
  SupervisorMessage,
  WorkerMessage,
} from '../worker/worker-messages.ts'

/** Remembers what a service announced, so a test can say what a person's tabs would have been told. */
export class RecordingPublisher implements ChangePublisher {
  readonly sent: Array<{ userId: string; event: RealtimeEvent }> = []

  publish(userId: string, event: RealtimeEvent): void {
    this.sent.push({ userId, event })
  }

  /** The events sent to one person, oldest first. */
  eventsFor(userId: string): RealtimeEvent[] {
    return this.sent
      .filter((entry) => entry.userId === userId)
      .map((entry) => entry.event)
  }

  clear(): void {
    this.sent.length = 0
  }
}

/** Remembers what a service said was done with an account. */
export class RecordingActivity implements ActivityRecorder {
  readonly recorded: Array<{ userId: string; event: ActivityEvent }> = []

  async record(userId: string, event: ActivityEvent): Promise<void> {
    this.recorded.push({ userId, event })
  }
}

export type SentWebhook = {
  url: string
  headers: Readonly<Record<string, string>>
  body: string
}

/** An app that takes webhooks: it answers what the test says. */
export class FakeWebhookPost implements WebhookPost {
  readonly sent: SentWebhook[] = []
  answer: PostOutcome = { status: 200, problem: null }
  #gate: Promise<void> = Promise.resolve()
  /** What is wrong with every address, when something is. */
  problem: string | null = null

  async post(
    url: string,
    headers: SentWebhook['headers'],
    body: string,
  ): Promise<PostOutcome> {
    this.sent.push({ url, headers, body })
    await this.#gate
    return this.answer
  }

  async problemWith(): Promise<string | null> {
    return this.problem
  }

  /** Answers nothing until what this returns is called. */
  hold(): () => void {
    let open = (): void => {}
    this.#gate = new Promise((resolve) => {
      open = resolve
    })
    return () => open()
  }
}

export class FixedClock implements Clock {
  #time: number

  constructor(start = '2026-01-01T00:00:00.000Z') {
    this.#time = new Date(start).getTime()
  }

  now(): Date {
    return new Date(this.#time)
  }

  advance(milliseconds: number): void {
    this.#time += milliseconds
  }
}

export class SequenceIds implements IdGenerator {
  #count = 0
  readonly #prefix: string

  constructor(prefix = 'id') {
    this.#prefix = prefix
  }

  next(): string {
    this.#count += 1
    return `${this.#prefix}-${this.#count}`
  }
}

/** A SourceStore that keeps bytes in memory, for tests of the rules that use it. */
export class MemorySourceStore implements SourceStore {
  readonly files = new Map<string, Buffer>()
  readonly staged = new Set<string>()

  async pathOf(contentHash: string): Promise<string> {
    return `memory://${contentHash}`
  }

  async open(contentHash: string): Promise<Readable> {
    const bytes = this.files.get(contentHash)
    if (bytes === undefined) throw new Error('missing file')
    return Readable.from([bytes])
  }

  async removeUnused(
    contentHash: string,
    isUsed: () => Promise<boolean>,
  ): Promise<boolean> {
    return !(await isUsed()) && this.files.delete(contentHash)
  }

  readonly modified = new Map<string, number>()

  async list(): Promise<Array<{ contentHash: string; modifiedMs: number }>> {
    return [...this.files.keys()].map((contentHash) => ({
      contentHash,
      modifiedMs: this.modified.get(contentHash) ?? 0,
    }))
  }

  async removeStaleUploads(): Promise<void> {}

  async stage(
    body: AsyncIterable<Uint8Array>,
    maxBytes: number,
  ): Promise<StagedUpload> {
    const parts: Buffer[] = []
    let bytes = 0
    for await (const chunk of body) {
      bytes += chunk.byteLength
      if (bytes > maxBytes) throw new LimitError('The image is too large.')
      parts.push(Buffer.from(chunk))
    }
    const data = Buffer.concat(parts)
    const contentHash = createHash('sha256').update(data).digest('hex')
    const token = `staged://${contentHash}`
    this.staged.add(token)
    return {
      contentHash,
      bytes,
      path: token,
      commit: async () => {
        this.staged.delete(token)
        if (!this.files.has(contentHash)) this.files.set(contentHash, data)
      },
      discard: async () => {
        this.staged.delete(token)
      },
    }
  }
}

/** Says every upload is an image of a fixed size, except the hashes it is told to refuse. */
export class FakeImageInspector implements ImageInspector {
  readonly refused = new Set<string>()
  info: ImageInfo = { mediaType: 'image/png', width: 10, height: 20 }

  async inspect(file: string): Promise<ImageInfo> {
    const hash = file.replace(/^.*:\/\//, '')
    if (this.refused.has(hash))
      throw new ValidationError('That file is not an image.')
    return this.info
  }
}

export async function* bytesOf(text: string): AsyncGenerator<Uint8Array> {
  yield new TextEncoder().encode(text)
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

/** A ResultStore that keeps files in memory; `keep` takes the file's content from `contents`. */
export class MemoryResultStore implements ResultStore {
  readonly files = new Map<string, string>()
  readonly modified = new Map<string, number>()
  /** What a temp file path contains, set by the test before `keep`. */
  readonly contents = new Map<string, string>()

  async pathOf(key: string): Promise<string> {
    return `memory-results://${key}`
  }

  async has(key: string): Promise<boolean> {
    return this.files.has(key)
  }

  async open(key: string): Promise<Readable> {
    const content = this.files.get(key)
    if (content === undefined) throw new Error('missing file')
    return Readable.from([Buffer.from(content)])
  }

  async removeUnused(
    key: string,
    isUsed: () => Promise<boolean>,
  ): Promise<boolean> {
    return !(await isUsed()) && this.files.delete(key)
  }

  async contentKey(file: string): Promise<string> {
    return createHash('sha256')
      .update(this.contents.get(file) ?? file)
      .digest('hex')
  }

  async keep(file: string, key: string): Promise<void> {
    if (this.files.has(key)) return
    this.files.set(key, this.contents.get(file) ?? file)
  }

  async list(): Promise<Array<{ key: string; modifiedMs: number }>> {
    return [...this.files.keys()].map((key) => ({
      key,
      modifiedMs: this.modified.get(key) ?? 0,
    }))
  }
}

const FAKE_SIZE = 10
/** The size the fake says a picture had before it was shrunk, so it is told apart from the size of the file written. */
const FAKE_PICTURE_WIDTH = 40
const FAKE_PICTURE_HEIGHT = 30

/** The colour of every pixel of the pyramids the fake writes. */
export const FAKE_PYRAMID_PIXEL = [10, 20, 30, 255] as const

/** A real tile pyramid of a picture of the fake's picture size, one colour all over, so what reads its tiles can be tested. */
async function writeFakePyramid(output: string): Promise<EngineOutput> {
  const size = { width: FAKE_PICTURE_WIDTH, height: FAKE_PICTURE_HEIGHT }
  const data = Buffer.alloc(
    size.width * size.height * FAKE_PYRAMID_PIXEL.length,
  )
  for (let at = 0; at < data.length; at += FAKE_PYRAMID_PIXEL.length) {
    data.set(FAKE_PYRAMID_PIXEL, at)
  }
  await writePyramid({ data, ...size }, output)
  return {
    ...size,
    pictureWidth: size.width,
    pictureHeight: size.height,
    bytes: pyramidBytes(size),
    format: 'pyramid',
  }
}

/** An ImageEngine that writes a small file naming what it was asked for, or a real tile pyramid for tiles, and records every request. */
export class FakeImageEngine implements ImageEngine {
  readonly requests: EngineRequest[] = []
  /** The preview copies asked for, apart from `requests` so a test of renders sees only its renders. */
  readonly copies: Array<{ input: string; output: string }> = []
  failWith: Error | undefined
  /** When set, `render` waits for it first, so a test can hold work in progress. */
  gate: Promise<void> | undefined

  async render(request: EngineRequest): Promise<EngineOutput> {
    this.requests.push(request)
    if (this.gate) await this.gate
    if (this.failWith) throw this.failWith
    if (request.target.kind === EngineTargetKind.Tiles) {
      return writeFakePyramid(request.output)
    }
    const text = `${request.target.kind}:${request.steps.length}`
    await writeFile(request.output, text)
    return {
      width: FAKE_SIZE,
      height: FAKE_SIZE,
      pictureWidth: FAKE_PICTURE_WIDTH,
      pictureHeight: FAKE_PICTURE_HEIGHT,
      bytes: text.length,
      format: 'webp',
    }
  }

  async previewCopy(input: string, output: string): Promise<EngineOutput> {
    this.copies.push({ input, output })
    if (this.failWith) throw this.failWith
    return writeFakePyramid(output)
  }
}

/** Remembers the preview copies a service asked for, instead of queueing them. */
export class RecordingPreviewCopies implements PreviewCopyRequests {
  readonly requests: Array<{ userId: string; image: PreviewCopyImage }> = []

  async request(actor: Actor, image: PreviewCopyImage): Promise<void> {
    this.requests.push({ userId: actor.userId, image })
  }
}

/** Stands in for SigLIP 2: every picture and text is given the same numbers, so search runs with no model. */
export class FakeSearchEngine implements SearchEngine {
  readonly model = defaultSearchModel()
  readonly pictures: string[] = []
  readonly texts: string[] = []

  #numbers(): Float32Array {
    const numbers = new Float32Array(this.model.dimensions)
    numbers[0] = 1
    return numbers
  }

  async picture(file: string): Promise<Float32Array> {
    this.pictures.push(file)
    return this.#numbers()
  }

  async text(text: string): Promise<Float32Array> {
    this.texts.push(text)
    return this.#numbers()
  }

  async close(): Promise<void> {}
}

/** Stands in for Florence-2: every picture's caption names its file, so captions run with no model. */
export class FakeCaptionEngine implements CaptionEngine {
  readonly model = defaultCaptionModel()
  readonly pictures: string[] = []

  async caption(file: string): Promise<string> {
    this.pictures.push(file)
    return `A picture of ${path.basename(file)}.`
  }

  async close(): Promise<void> {}
}

/** Stands in for PaddleOCR: every picture's text names its file and the script, so text reading runs with no model. */
export class FakeTextReadingEngine implements TextReadingEngine {
  readonly pictures: Array<{ file: string; script: string }> = []

  async read(file: string, script: string): Promise<string> {
    this.pictures.push({ file, script })
    return `Text of ${path.basename(file)} in ${script}`
  }

  async close(): Promise<void> {}
}

/** Remembers the pictures a service asked to have worked out in the background, instead of queueing them. */
export class RecordingNewPictures implements NewPictureRequests {
  readonly requests: Array<{ userId: string; sourceId: string }> = []

  async request(actor: Actor, sourceId: string): Promise<void> {
    this.requests.push({ userId: actor.userId, sourceId })
  }
}

/** An AiEngine that writes a small file per image and records every batch; it can be held, failed or cancelled. */
export class FakeAiEngine implements AiStepEngine {
  readonly batches: AiBatch[] = []
  /** How many times a running batch was told to stop. */
  cancelled = 0
  failWith: Error | undefined
  gate: Promise<void> | undefined
  /** What each image is written as; a short text by default, which is not an image. */
  output: Uint8Array | undefined
  catalogueOf: AiCatalogue = {
    tool: AiToolId.Upscale,
    defaultModel: 'fake',
    models: [],
  }

  run(batch: AiBatch, onProgress: AiProgressListener): RunningAi {
    this.batches.push(batch)
    let cancelled = false
    let stop: (() => void) | undefined
    const stopped = new Promise<never>((_resolve, reject) => {
      stop = () => reject(new AiCancelledError())
    })
    const work = async () => {
      if (this.gate) await this.gate
      if (cancelled) throw new AiCancelledError()
      if (this.failWith) throw new AiEngineError(this.failWith.message)
      const done: Array<{ id: string; width: number; height: number }> = []
      for (const request of batch.requests) {
        await writeFile(request.output, this.output ?? `ai:${request.id}`)
        done.push({
          id: request.id,
          width: FAKE_SIZE * 4,
          height: FAKE_SIZE * 4,
        })
        onProgress(done.length / batch.requests.length)
      }
      return done
    }
    return {
      result: Promise.race([work(), stopped]),
      cancel: () => {
        if (!cancelled) this.cancelled += 1
        cancelled = true
        stop?.()
      },
    }
  }

  async catalogue(_tool: AiToolId): Promise<AiCatalogue> {
    return this.catalogueOf
  }
}

let nextFakePid = 1_000_000

/** A worker process as the supervisor sees it, driven by the test: it is ready, stopping or gone when the test says. */
export class FakeWorkerProcess implements WorkerProcess {
  readonly pid = nextFakePid++
  readonly sent: SupervisorMessage[] = []
  stopRequested = false
  killed = false
  exited = false
  #onMessage: (message: WorkerMessage) => void = () => {}
  #onExit: (exit: WorkerExit) => void = () => {}

  /** `exitsWhenStopped`: ends as soon as it is asked to stop, like a worker with no job running. */
  constructor(
    readonly pool: WorkerPool,
    readonly exitsWhenStopped = false,
  ) {}

  send(message: SupervisorMessage): void {
    this.sent.push(message)
  }

  stop(): void {
    this.stopRequested = true
    if (this.exitsWhenStopped) {
      queueMicrotask(() => this.exit({ code: 0, signal: null }))
    }
  }

  kill(): void {
    this.killed = true
    this.exit({ code: null, signal: 'SIGKILL' })
  }

  onMessage(listener: (message: WorkerMessage) => void): void {
    this.#onMessage = listener
  }

  onExit(listener: (exit: WorkerExit) => void): void {
    this.#onExit = listener
  }

  ready(): void {
    this.#onMessage({ type: 'ready' })
  }

  stopping(): void {
    this.#onMessage({ type: 'stopping' })
  }

  exit(exit: WorkerExit = { code: 1, signal: null }): void {
    if (this.exited) return
    this.exited = true
    this.#onExit(exit)
  }
}

/** The rate limits while Valkey cannot be reached. */
export const unreachableRateLimiter: RateLimiter = {
  take: async () => {
    throw new UnavailableError('Lemonify is busy right now.')
  },
}
