import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

import { promptFits } from '@/features/ai/click-prompt'
import { AI_TOOLS, ClickSelectSettingsSchema } from '@/features/ai/ai-tools'
import type { ClickSelectSettings } from '@/features/ai/ai-tools'
import { segmentGreys, segmentInput, segmentPrompt } from '@/lib/ai/segment'
import type { SegmentMasks, SegmentPromptTensors } from '@/lib/ai/segment'
import { segmentModelManifest } from '@/lib/ai/segment-catalogue'
import type { SegmentModel } from '@/lib/ai/segment-catalogue'
import { installSegmentModel } from '@/lib/ai/onnx-models'
import type { SegmentModelPaths } from '@/lib/ai/onnx-models'

import type { OnnxDevice } from '../config/config.ts'
import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import type {
  AiBatch,
  AiCpuListener,
  AiEngine,
  AiImageRequest,
  AiImageResult,
  AiProgressListener,
  RunningAi,
} from './ai-engine.ts'
import { freeGpuBytes } from './gpu-memory.ts'
import { PlacedSessions } from './placed-sessions.ts'
import type { Placed } from './placed-sessions.ts'
import { onnxRuntimeSegmentSession } from './segment-session.ts'

const RGBA = 4
/** How many encoded pictures are kept for the clicks after the first; each SAM 2.1 tiny embedding is about 17 MB. */
const KEPT_PICTURES = 4
const OFF_THE_PICTURE =
  "A click or the box lies outside the layer's pixels; the layer may have changed. Select again."

/** An encoded picture, kept for the clicks on it; `release` frees its tensors. */
export interface SegmentEmbedding {
  release(): void
}

/** A loaded model: the encoder, run once per picture, and the decoder, run once per click (AI tools decision 13). */
export interface SegmentSession {
  encode(input: Float32Array): Promise<SegmentEmbedding>
  decode(
    embedding: SegmentEmbedding,
    prompt: SegmentPromptTensors,
  ): Promise<SegmentMasks>
  /** Frees the model's native memory; the session is not used again. */
  release(): Promise<void>
}

export type SegmentSessionFactory = (
  paths: SegmentModelPaths,
  device: OnnxDevice,
  model: SegmentModel,
) => Promise<SegmentSession>

export interface SegmentEngineOptions {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  device: OnnxDevice
  /** The catalogue; the pinned one unless a test gives its own. */
  models?: ReadonlyArray<SegmentModel>
  /** Downloads a model on first use, checked by SHA-256 (decision 6). */
  install?: (root: string, model: SegmentModel) => Promise<SegmentModelPaths>
  createSession?: SegmentSessionFactory
  /** The free graphics memory now (AI tools decision 49); read from `vulkaninfo` unless a test gives its own. */
  freeGpuBytes?: () => Promise<number | undefined>
  /** How many encoded pictures are kept; four unless a test asks for fewer. */
  keptPictures?: number
}

interface Picture {
  pixels: Uint8Array
  width: number
  height: number
}

function toolFailed(
  model: SegmentModel,
  detail: string,
  cause: unknown,
): AiEngineError {
  const reason = cause instanceof Error ? cause.message : String(cause)
  return new AiEngineError(`${AI_TOOLS[model.tool].label} failed.`, {
    cause,
    detail: `${detail} ${reason}`,
  })
}

function where(device: OnnxDevice): string {
  return device === 'cpu'
    ? 'the CPU.'
    : 'the GPU. Check that the GPU driver supports Vulkan, or run on the CPU with LEMONIFY_ONNX_DEVICE=cpu.'
}

function settingsOf(batch: AiBatch): ClickSelectSettings {
  const parsed = ClickSelectSettingsSchema.safeParse(batch.settings)
  if (!parsed.success)
    throw new AiEngineError('Those are not Click to select settings.')
  return parsed.data
}

async function readPicture(file: string): Promise<Picture> {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.channels !== RGBA)
    throw new AiEngineError('The picture could not be read as RGBA.')
  return {
    pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.height,
  }
}

function pictureKey(model: SegmentModel, picture: Picture): string {
  return createHash('sha256')
    .update(`${model.name}:${picture.width}x${picture.height}:`)
    .update(picture.pixels)
    .digest('hex')
}

/**
 * Click to select's engine (AI tools decisions 12 and 13): a promptable
 * segmentation model on ONNX Runtime. The model is downloaded the first time
 * it is used and loaded once per process. A picture is encoded the first
 * time it is clicked on and the encoding kept, by the picture's pixels, for
 * the clicks after it, which only run the small decoder; the least recently
 * used encodings are freed once more are kept than allowed.
 */
export class SegmentEngine implements AiEngine {
  readonly #options: SegmentEngineOptions
  readonly #sessions: PlacedSessions<Placed<SegmentSession>>
  readonly #embeddings = new Map<string, Promise<SegmentEmbedding>>()

  constructor(options: SegmentEngineOptions) {
    this.#options = options
    this.#sessions = new PlacedSessions({
      device: options.device,
      freeGpuBytes: options.freeGpuBytes ?? freeGpuBytes,
    })
  }

  run(
    batch: AiBatch,
    onProgress: AiProgressListener,
    onCpu: AiCpuListener = () => {},
  ): RunningAi {
    let cancelled = false
    const result = this.#execute(batch, onProgress, onCpu, () => cancelled)
    return {
      result,
      cancel: () => {
        cancelled = true
      },
    }
  }

  close(): Promise<void> {
    return this.#sessions.close()
  }

  releaseGpu(): Promise<void> {
    return this.#sessions.releaseGpu()
  }

  /** Frees the encodings made on `device`; they belong to the session being released. */
  async #forgetEmbeddings(device: OnnxDevice): Promise<void> {
    const forgotten: Promise<SegmentEmbedding>[] = []
    for (const [key, encoding] of this.#embeddings) {
      if (!key.startsWith(`${device}:`)) continue
      this.#embeddings.delete(key)
      forgotten.push(encoding)
    }
    for (const embedding of await Promise.allSettled(forgotten))
      if (embedding.status === 'fulfilled') embedding.value.release()
  }

  #model(name: string): SegmentModel {
    const models = this.#options.models ?? segmentModelManifest().models
    const model = models.find((candidate) => candidate.name === name)
    if (model === undefined)
      throw new AiEngineError(`There is no segmentation model "${name}".`)
    return model
  }

  async #load(
    model: SegmentModel,
    device: OnnxDevice,
  ): Promise<Placed<SegmentSession>> {
    const { modelsRoot } = this.#options
    const install = this.#options.install ?? installSegmentModel
    const create = this.#options.createSession ?? onnxRuntimeSegmentSession
    const paths = await install(modelsRoot, model)
    try {
      const session = await create(paths, device, model)
      return {
        session,
        device,
        release: async () => {
          await this.#forgetEmbeddings(device)
          await session.release()
        },
      }
    } catch (error) {
      throw toolFailed(
        model,
        `Lemonify could not load ${model.description} on ${where(device)}`,
        error,
      )
    }
  }

  /** The picture's encoding, kept or made, marked as the most recently used. */
  #embedding(
    { session, device }: Placed<SegmentSession>,
    model: SegmentModel,
    picture: Picture,
  ): Promise<SegmentEmbedding> {
    const key = `${device}:${pictureKey(model, picture)}`
    const kept = this.#embeddings.get(key)
    if (kept !== undefined) {
      this.#embeddings.delete(key)
      this.#embeddings.set(key, kept)
      return kept
    }
    const encoding = session.encode(
      segmentInput(picture.pixels, picture.width, picture.height, model.input),
    )
    this.#embeddings.set(key, encoding)
    encoding.catch(() => this.#embeddings.delete(key))
    this.#dropOldest()
    return encoding
  }

  #dropOldest(): void {
    const kept = this.#options.keptPictures ?? KEPT_PICTURES
    for (const [key, encoding] of this.#embeddings) {
      if (this.#embeddings.size <= kept) return
      this.#embeddings.delete(key)
      encoding.then(
        (embedding) => embedding.release(),
        () => {},
      )
    }
  }

  async #masks(
    placed: Placed<SegmentSession>,
    model: SegmentModel,
    settings: ClickSelectSettings,
    picture: Picture,
  ): Promise<SegmentMasks> {
    try {
      const embedding = await this.#embedding(placed, model, picture)
      return await placed.session.decode(
        embedding,
        segmentPrompt(
          settings.prompt,
          picture.width,
          picture.height,
          model.input.size,
        ),
      )
    } catch (error) {
      throw toolFailed(
        model,
        `${model.description} failed while running on ${where(placed.device)}`,
        error,
      )
    }
  }

  async #select(
    model: SegmentModel,
    settings: ClickSelectSettings,
    request: AiImageRequest,
    onCpu: AiCpuListener,
    isCancelled: () => boolean,
  ): Promise<AiImageResult> {
    const picture = await readPicture(request.input)
    if (!promptFits(settings.prompt, picture.width, picture.height))
      throw new AiEngineError(OFF_THE_PICTURE)
    if (isCancelled()) throw new AiCancelledError()
    const masks = await this.#sessions.run(
      model.name,
      model.gpuBytes,
      (device) => this.#load(model, device),
      (placed) => this.#masks(placed, model, settings, picture),
      onCpu,
    )
    const greys = segmentGreys(
      masks,
      picture.pixels,
      picture.width,
      picture.height,
      model.input,
    )
    const png = await sharp(greys, {
      raw: { width: picture.width, height: picture.height, channels: 1 },
    })
      .toColourspace('b-w')
      .png()
      .toBuffer()
    await writeFile(request.output, png)
    return { id: request.id, width: picture.width, height: picture.height }
  }

  async #execute(
    batch: AiBatch,
    onProgress: AiProgressListener,
    onCpu: AiCpuListener,
    isCancelled: () => boolean,
  ): Promise<ReadonlyArray<AiImageResult>> {
    const settings = settingsOf(batch)
    const model = this.#model(settings.model)
    const done: AiImageResult[] = []
    for (const request of batch.requests) {
      if (isCancelled()) throw new AiCancelledError()
      done.push(
        await this.#select(model, settings, request, onCpu, isCancelled),
      )
      onProgress(done.length / batch.requests.length)
    }
    return done
  }
}
