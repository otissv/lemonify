import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

import { AI_TOOLS, ObjectRemovalSettingsSchema } from '@/features/ai/ai-tools'
import type { ObjectRemovalSettings } from '@/features/ai/ai-tools'
import { NOTHING_TO_REMOVE } from '@/features/ai/object-area'
import {
  areaBounds,
  inpaintCrop,
  inpaintFill,
  inpaintTensors,
} from '@/lib/ai/inpaint'
import { inpaintModelManifest } from '@/lib/ai/inpaint-catalogue'
import type { InpaintModel } from '@/lib/ai/inpaint-catalogue'
import { installInpaintModel } from '@/lib/ai/onnx-models'

import type { OnnxDevice } from '../config/config.ts'
import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import type {
  AiBatch,
  AiEngine,
  AiImageRequest,
  AiImageResult,
  AiProgressListener,
  RunningAi,
} from './ai-engine.ts'
import { onnxRuntimeInpaintSession } from './inpaint-session.ts'
import { AreaOffPictureError, storedAreaGreys } from './stored-area.ts'

const RGBA = 4

/** A loaded model: takes the crop and its mask in the model's square, gives the filled square. */
export interface InpaintSession {
  run(image: Float32Array, mask: Float32Array): Promise<Float32Array>
  /** Frees the model's native memory; the session is not used again. */
  release(): Promise<void>
}

export type InpaintSessionFactory = (
  file: string,
  device: OnnxDevice,
  model: InpaintModel,
) => Promise<InpaintSession>

export interface InpaintEngineOptions {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  device: OnnxDevice
  /** The catalogue; the pinned one unless a test gives its own. */
  models?: ReadonlyArray<InpaintModel>
  /** Downloads a model on first use, checked by SHA-256 (decision 6). */
  install?: (root: string, model: InpaintModel) => Promise<string>
  createSession?: InpaintSessionFactory
}

function toolFailed(
  model: InpaintModel,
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

function settingsOf(batch: AiBatch): ObjectRemovalSettings {
  const parsed = ObjectRemovalSettingsSchema.safeParse(batch.settings)
  if (!parsed.success)
    throw new AiEngineError('Those are not Object removal settings.')
  return parsed.data
}

/**
 * Object removal's engine (AI tools decisions 16 to 20): an inpainting model
 * on ONNX Runtime. The model is downloaded the first time it is used and
 * loaded once per process. Each picture is filled in one crop around its
 * area, scaled to the model's square and back, and the fill written as an
 * RGBA PNG the size of that crop, opaque only where the area is.
 */
export class InpaintEngine implements AiEngine {
  readonly #options: InpaintEngineOptions
  readonly #sessions = new Map<string, Promise<InpaintSession>>()

  constructor(options: InpaintEngineOptions) {
    this.#options = options
  }

  run(batch: AiBatch, onProgress: AiProgressListener): RunningAi {
    let cancelled = false
    const result = this.#execute(batch, onProgress, () => cancelled)
    return {
      result,
      cancel: () => {
        cancelled = true
      },
    }
  }

  async close(): Promise<void> {
    const loading = [...this.#sessions.values()]
    this.#sessions.clear()
    for (const session of await Promise.allSettled(loading))
      if (session.status === 'fulfilled') await session.value.release()
  }

  #model(name: string): InpaintModel {
    const models = this.#options.models ?? inpaintModelManifest().models
    const model = models.find((candidate) => candidate.name === name)
    if (model === undefined)
      throw new AiEngineError(`There is no inpainting model "${name}".`)
    return model
  }

  #session(model: InpaintModel): Promise<InpaintSession> {
    const loaded = this.#sessions.get(model.name)
    if (loaded !== undefined) return loaded
    const loading = this.#load(model)
    this.#sessions.set(model.name, loading)
    loading.catch(() => this.#sessions.delete(model.name))
    return loading
  }

  async #load(model: InpaintModel): Promise<InpaintSession> {
    const { modelsRoot, device } = this.#options
    const install = this.#options.install ?? installInpaintModel
    const create = this.#options.createSession ?? onnxRuntimeInpaintSession
    const file = await install(modelsRoot, model)
    try {
      return await create(file, device, model)
    } catch (error) {
      throw toolFailed(
        model,
        `Lemonify could not load ${model.description} on ${where(device)}`,
        error,
      )
    }
  }

  async #fill(
    session: InpaintSession,
    model: InpaintModel,
    settings: ObjectRemovalSettings,
    request: AiImageRequest,
  ): Promise<AiImageResult> {
    const { data, info } = await sharp(request.input)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    if (info.channels !== RGBA)
      throw new AiEngineError('The picture could not be read as RGBA.')
    const { width, height } = info
    const pixels = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    let greys: Uint8Array
    try {
      greys = await storedAreaGreys(settings.area, width, height)
    } catch (error) {
      if (error instanceof AreaOffPictureError)
        throw new AiEngineError(error.message)
      throw error
    }
    const bounds = areaBounds(greys, width, height)
    if (bounds === undefined) throw new AiEngineError(NOTHING_TO_REMOVE)
    const crop = inpaintCrop(bounds, { width, height }, model.input)
    const { image, mask } = inpaintTensors(
      pixels,
      width,
      height,
      greys,
      crop,
      model.input.size,
    )
    let output: Float32Array
    try {
      output = await session.run(image, mask)
    } catch (error) {
      if (error instanceof AiEngineError) throw error
      throw toolFailed(
        model,
        `${model.description} failed while running on ${where(this.#options.device)}`,
        error,
      )
    }
    const fill = inpaintFill(output, crop, greys, width, {
      size: model.input.size,
      max: model.output.max,
    })
    const png = await sharp(Buffer.from(fill.data), {
      raw: { width: fill.width, height: fill.height, channels: RGBA },
    })
      .png()
      .toBuffer()
    await writeFile(request.output, png)
    return { id: request.id, width: fill.width, height: fill.height }
  }

  async #execute(
    batch: AiBatch,
    onProgress: AiProgressListener,
    isCancelled: () => boolean,
  ): Promise<ReadonlyArray<AiImageResult>> {
    const settings = settingsOf(batch)
    const model = this.#model(settings.model)
    if (isCancelled()) throw new AiCancelledError()
    const session = await this.#session(model)
    const done: AiImageResult[] = []
    for (const request of batch.requests) {
      if (isCancelled()) throw new AiCancelledError()
      done.push(await this.#fill(session, model, settings, request))
      onProgress(done.length / batch.requests.length)
    }
    return done
  }
}
