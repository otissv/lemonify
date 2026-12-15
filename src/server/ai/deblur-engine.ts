import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

import {
  AI_TOOLS,
  AiToolId,
  DeblurBlur,
  DeblurSettingsSchema,
} from '@/features/ai/ai-tools'
import type { AiCatalogue, DeblurSettings } from '@/features/ai/ai-tools'
import { ImageTiles } from '@/lib/ai/image-tiles'
import { DeblurRunsOn, deblurModelsFor } from '@/lib/ai/deblur-catalogue'
import type { DeblurModel } from '@/lib/ai/deblur-catalogue'
import { installDeblurModel } from '@/lib/ai/onnx-models'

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
import { onnxRuntimeDeblurSession } from './deblur-session.ts'
import { freeGpuBytes } from './gpu-memory.ts'
import { PlacedSessions } from './placed-sessions.ts'
import type { Placed } from './placed-sessions.ts'

const RGBA = 4

/** A loaded model: takes one square as RGB planes in 0 to 1, gives the sharpened square the same way. */
export interface DeblurSession {
  run(input: Float32Array): Promise<Float32Array>
  /** Frees the model's native memory; the session is not used again. */
  release(): Promise<void>
}

export type DeblurSessionFactory = (
  file: string,
  device: OnnxDevice,
  model: DeblurModel,
) => Promise<DeblurSession>

export interface DeblurEngineOptions {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  device: OnnxDevice
  /** The models the server runs; the pinned catalogue's unless a test gives its own. */
  models?: ReadonlyArray<DeblurModel>
  /** Downloads a model on first use, checked by SHA-256 (decisions 6 and 67). */
  install?: (root: string, model: DeblurModel) => Promise<string>
  createSession?: DeblurSessionFactory
  /** The free graphics memory now (AI tools decision 49); read from `vulkaninfo` unless a test gives its own. */
  freeGpuBytes?: () => Promise<number | undefined>
}

/** A picture read for deblurring, with the squares it is cut into. */
interface Prepared {
  request: AiImageRequest
  pixels: Uint8Array
  tiles: ImageTiles
}

function toolFailed(
  model: DeblurModel,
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

function settingsOf(batch: AiBatch): DeblurSettings {
  const parsed = DeblurSettingsSchema.safeParse(batch.settings)
  if (!parsed.success) throw new AiEngineError('Those are not Deblur settings.')
  return parsed.data
}

async function prepare(
  request: AiImageRequest,
  tile: number,
): Promise<Prepared> {
  const { data, info } = await sharp(request.input)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.channels !== RGBA)
    throw new AiEngineError('The picture could not be read as RGBA.')
  return {
    request,
    pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    tiles: new ImageTiles(info.width, info.height, tile),
  }
}

/**
 * Deblur's engine (AI tools decisions 65, 66 and 68): Restormer on ONNX
 * Runtime, its motion model or its defocus model as the step's blur says.
 * Each model is downloaded the first time it is used and loaded once per
 * process. Each picture goes through the model in overlapping squares,
 * blended where they overlap, and is written as an RGBA PNG of its own size
 * with its own transparency, at full Strength: Strength is drawn over the
 * kept result (decision 70), so the engine never reads it. Cancelling stops
 * between squares.
 */
export class DeblurEngine implements AiStepEngine {
  readonly #options: DeblurEngineOptions
  readonly #sessions: PlacedSessions<Placed<DeblurSession>>

  constructor(options: DeblurEngineOptions) {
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
    if (tool !== AiToolId.Deblur)
      throw new AiEngineError(`This engine has no models for "${tool}".`)
    const summaries = []
    for (const { name, description, blur } of this.#models())
      summaries.push({ name, description, blur })
    return {
      tool: AiToolId.Deblur,
      defaultBlur: DeblurBlur.Motion,
      models: summaries,
    }
  }

  close(): Promise<void> {
    return this.#sessions.close()
  }

  releaseGpu(): Promise<void> {
    return this.#sessions.releaseGpu()
  }

  #models(): ReadonlyArray<DeblurModel> {
    return this.#options.models ?? deblurModelsFor(DeblurRunsOn.Server)
  }

  #model(blur: DeblurBlur): DeblurModel {
    const model = this.#models().find((candidate) => candidate.blur === blur)
    if (model === undefined)
      throw new AiEngineError(`There is no deblurring model for ${blur} blur.`)
    return model
  }

  async #load(
    model: DeblurModel,
    device: OnnxDevice,
  ): Promise<Placed<DeblurSession>> {
    const { modelsRoot } = this.#options
    const install = this.#options.install ?? installDeblurModel
    const create = this.#options.createSession ?? onnxRuntimeDeblurSession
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
    const model = this.#model(settingsOf(batch).blur)
    const prepared: Prepared[] = []
    for (const request of batch.requests)
      prepared.push(await prepare(request, model.input.tile))
    let total = 0
    for (const picture of prepared) total += picture.tiles.tiles().length
    let done = 0
    const results: AiImageResult[] = []
    for (const picture of prepared) {
      for (const tile of picture.tiles.tiles()) {
        if (isCancelled()) throw new AiCancelledError()
        const input = picture.tiles.input(picture.pixels, tile)
        picture.tiles.add(
          tile,
          await this.#sessions.run(
            model.name,
            model.gpuBytes,
            (device) => this.#load(model, device),
            (placed) => this.#deblur(placed, model, input),
            onCpu,
          ),
        )
        done += 1
        onProgress(done / total)
      }
      if (isCancelled()) throw new AiCancelledError()
      results.push(await this.#write(picture))
    }
    return results
  }

  async #deblur(
    placed: Placed<DeblurSession>,
    model: DeblurModel,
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

  async #write({ request, pixels, tiles }: Prepared): Promise<AiImageResult> {
    const { width, height } = tiles
    const png = await sharp(Buffer.from(tiles.result(pixels)), {
      raw: { width, height, channels: RGBA },
    })
      .png()
      .toBuffer()
    await writeFile(request.output, png)
    return { id: request.id, width, height }
  }
}
