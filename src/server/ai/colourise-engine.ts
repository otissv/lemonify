import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

import {
  AI_TOOLS,
  AiToolId,
  ColouriseSettingsSchema,
} from '@/features/ai/ai-tools'
import type { AiCatalogue, ColouriseSettings } from '@/features/ai/ai-tools'
import { colourisedPicture, colouriseInput } from '@/lib/ai/colourise'
import {
  ColouriseRunsOn,
  colouriseModelManifest,
} from '@/lib/ai/colourise-catalogue'
import type { ColouriseModel } from '@/lib/ai/colourise-catalogue'
import { installColouriseModel } from '@/lib/ai/onnx-models'

import type { OnnxDevice } from '../config/config.ts'
import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import type {
  AiBatch,
  AiCpuListener,
  AiImageRequest,
  AiImageResult,
  AiProgressListener,
  AiStepEngine,
  RunningAi,
} from './ai-engine.ts'
import { onnxRuntimeColouriseSession } from './colourise-session.ts'
import { freeGpuBytes } from './gpu-memory.ts'
import { PlacedSessions } from './placed-sessions.ts'
import type { Placed } from './placed-sessions.ts'

const RGBA = 4

/** A loaded model: takes its square as three equal grey RGB planes in 0 to 1, gives that square's colour as Lab a and b planes. */
export interface ColouriseSession {
  run(input: Float32Array): Promise<Float32Array>
  /** Frees the model's native memory; the session is not used again. */
  release(): Promise<void>
}

export type ColouriseSessionFactory = (
  file: string,
  device: OnnxDevice,
  model: ColouriseModel,
) => Promise<ColouriseSession>

export interface ColouriseEngineOptions {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  device: OnnxDevice
  /** The models the server runs; the pinned catalogue's unless a test gives its own. */
  models?: ReadonlyArray<ColouriseModel>
  /** Downloads a model on first use, checked by SHA-256 (decision 6). */
  install?: (root: string, model: ColouriseModel) => Promise<string>
  createSession?: ColouriseSessionFactory
  /** The free graphics memory now (AI tools decision 49); read from `vulkaninfo` unless a test gives its own. */
  freeGpuBytes?: () => Promise<number | undefined>
}

/** A picture read for colourising. */
interface Prepared {
  request: AiImageRequest
  pixels: Uint8Array
  width: number
  height: number
}

function toolFailed(
  model: ColouriseModel,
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

function settingsOf(batch: AiBatch): ColouriseSettings {
  const parsed = ColouriseSettingsSchema.safeParse(batch.settings)
  if (!parsed.success)
    throw new AiEngineError('Those are not Colourise settings.')
  return parsed.data
}

async function prepare(request: AiImageRequest): Promise<Prepared> {
  const { data, info } = await sharp(request.input)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.channels !== RGBA)
    throw new AiEngineError('The picture could not be read as RGBA.')
  return {
    request,
    pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width: info.width,
    height: info.height,
  }
}

/**
 * Colourise's engine (AI tools decisions 60 and 62): DDColor on ONNX
 * Runtime. The model is downloaded the first time it is used and loaded once
 * per process. Each picture goes through the model once at its square, and
 * the colour it gives is joined with the picture's own lightness at full
 * size, written as an RGBA PNG of its own size with its own transparency.
 * The result is the model's colour at full Strength; Strength is drawn over
 * it (decision 64). Cancelling stops between pictures.
 */
export class ColouriseEngine implements AiStepEngine {
  readonly #options: ColouriseEngineOptions
  readonly #sessions: PlacedSessions<Placed<ColouriseSession>>

  constructor(options: ColouriseEngineOptions) {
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

  async catalogue(tool: AiToolId): Promise<AiCatalogue> {
    const models = this.#models()
    const [first] = models
    if (tool !== AiToolId.Colourise || first === undefined)
      throw new AiEngineError(`This engine has no models for "${tool}".`)
    const summaries = []
    for (const { name, description } of models)
      summaries.push({ name, description })
    return {
      tool: AiToolId.Colourise,
      defaultModel: first.name,
      models: summaries,
    }
  }

  close(): Promise<void> {
    return this.#sessions.close()
  }

  releaseGpu(): Promise<void> {
    return this.#sessions.releaseGpu()
  }

  #models(): ReadonlyArray<ColouriseModel> {
    if (this.#options.models !== undefined) return this.#options.models
    const models: ColouriseModel[] = []
    for (const model of colouriseModelManifest().models)
      if (model.runsOn.includes(ColouriseRunsOn.Server)) models.push(model)
    return models
  }

  #model(name: string): ColouriseModel {
    const model = this.#models().find((candidate) => candidate.name === name)
    if (model === undefined)
      throw new AiEngineError(`There is no colourising model "${name}".`)
    return model
  }

  async #load(
    model: ColouriseModel,
    device: OnnxDevice,
  ): Promise<Placed<ColouriseSession>> {
    const { modelsRoot } = this.#options
    const install = this.#options.install ?? installColouriseModel
    const create = this.#options.createSession ?? onnxRuntimeColouriseSession
    const file = await install(modelsRoot, model)
    try {
      const session = await create(file, device, model)
      return { session, device, release: () => session.release() }
    } catch (error) {
      throw toolFailed(
        model,
        `Lemonify could not load ${model.description} on ${where(device)}`,
        error,
      )
    }
  }

  async #execute(
    batch: AiBatch,
    onProgress: AiProgressListener,
    onCpu: AiCpuListener,
    isCancelled: () => boolean,
  ): Promise<ReadonlyArray<AiImageResult>> {
    const model = this.#model(settingsOf(batch).model)
    const { size } = model.input
    const results: AiImageResult[] = []
    for (const request of batch.requests) {
      if (isCancelled()) throw new AiCancelledError()
      const picture = await prepare(request)
      const input = colouriseInput(
        picture.pixels,
        picture.width,
        picture.height,
        size,
      )
      const ab = await this.#sessions.run(
        model.name,
        model.gpuBytes,
        (device) => this.#load(model, device),
        (placed) => this.#colourise(placed, model, input),
        onCpu,
      )
      results.push(
        await this.#write(
          picture,
          colourisedPicture(
            picture.pixels,
            picture.width,
            picture.height,
            ab,
            size,
          ),
        ),
      )
      onProgress(results.length / batch.requests.length)
    }
    return results
  }

  async #colourise(
    placed: Placed<ColouriseSession>,
    model: ColouriseModel,
    input: Float32Array,
  ): Promise<Float32Array> {
    try {
      return await placed.session.run(input)
    } catch (error) {
      if (error instanceof AiEngineError) throw error
      throw toolFailed(
        model,
        `${model.description} failed while running on ${where(placed.device)}`,
        error,
      )
    }
  }

  async #write(
    { request, width, height }: Prepared,
    pixels: Uint8Array,
  ): Promise<AiImageResult> {
    const png = await sharp(Buffer.from(pixels), {
      raw: { width, height, channels: RGBA },
    })
      .png()
      .toBuffer()
    await writeFile(request.output, png)
    return { id: request.id, width, height }
  }
}
