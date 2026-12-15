import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

import {
  AI_TOOLS,
  AiToolId,
  FACE_RESTORE_STRENGTH,
  FaceRestoreSettingsSchema,
} from '@/features/ai/ai-tools'
import type { AiCatalogue, FaceRestoreSettings } from '@/features/ai/ai-tools'
import {
  FaceRestoreRunsOn,
  faceRestoreModelManifest,
} from '@/lib/ai/face-restore-catalogue'
import type { FaceRestoreModel } from '@/lib/ai/face-restore-catalogue'
import { restoredFaces } from '@/lib/ai/face-restore-run'
import type { DetectorOutputs } from '@/lib/ai/face-restore'
import { installFaceRestoreModel } from '@/lib/ai/onnx-models'
import type { FaceRestoreModelPaths } from '@/lib/ai/onnx-models'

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
import { freeGpuBytes } from './gpu-memory.ts'
import { PlacedSessions } from './placed-sessions.ts'
import type { Placed } from './placed-sessions.ts'
import { onnxRuntimeFaceRestoreSession } from './face-restore-session.ts'

const RGBA = 4

/** The two loaded models: the face finder, and the restoring model, which takes one lined-up face and gives it back restored. */
export interface FaceRestoreSession {
  detect(input: Float32Array): Promise<DetectorOutputs>
  restore(input: Float32Array): Promise<Float32Array>
  /** Frees both models' native memory; the session is not used again. */
  release(): Promise<void>
}

export type FaceRestoreSessionFactory = (
  paths: FaceRestoreModelPaths,
  device: OnnxDevice,
  model: FaceRestoreModel,
) => Promise<FaceRestoreSession>

export interface FaceRestoreEngineOptions {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  device: OnnxDevice
  /** The models the server runs; the pinned catalogue's unless a test gives its own. */
  models?: ReadonlyArray<FaceRestoreModel>
  /** Downloads the models on first use, checked by SHA-256 (decision 6). */
  install?: (
    root: string,
    model: FaceRestoreModel,
  ) => Promise<FaceRestoreModelPaths>
  createSession?: FaceRestoreSessionFactory
  /** The free graphics memory now (AI tools decision 49); read from `vulkaninfo` unless a test gives its own. */
  freeGpuBytes?: () => Promise<number | undefined>
}

const LABEL = AI_TOOLS[AiToolId.FaceRestore].label

function toolFailed(detail: string, cause: unknown): AiEngineError {
  const reason = cause instanceof Error ? cause.message : String(cause)
  return new AiEngineError(`${LABEL} failed.`, {
    cause,
    detail: `${detail} ${reason}`,
  })
}

function where(device: OnnxDevice): string {
  return device === 'cpu'
    ? 'the CPU.'
    : 'the GPU. Check that the GPU driver supports Vulkan, or run on the CPU with LEMONIFY_ONNX_DEVICE=cpu.'
}

function settingsOf(batch: AiBatch): FaceRestoreSettings {
  const parsed = FaceRestoreSettingsSchema.safeParse(batch.settings)
  if (!parsed.success)
    throw new AiEngineError(`Those are not ${LABEL} settings.`)
  return parsed.data
}

/**
 * Face restoration's engine (AI tools decisions 41 to 45): YuNet finds the
 * faces and RestoreFormer++ restores each one, on ONNX Runtime. The models
 * are downloaded the first time they are used and loaded once per process.
 * Each picture is written as an RGBA PNG of its own size with its own
 * transparency; one with no faces, or a Strength of 0, is written as it was.
 * Cancelling stops between faces.
 */
export class FaceRestoreEngine implements AiStepEngine {
  readonly #options: FaceRestoreEngineOptions
  readonly #sessions: PlacedSessions<Placed<FaceRestoreSession>>

  constructor(options: FaceRestoreEngineOptions) {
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
    if (tool !== AiToolId.FaceRestore || first === undefined)
      throw new AiEngineError(`This engine has no models for "${tool}".`)
    const summaries = []
    for (const { name, description } of models)
      summaries.push({ name, description })
    return {
      tool: AiToolId.FaceRestore,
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

  #models(): ReadonlyArray<FaceRestoreModel> {
    if (this.#options.models !== undefined) return this.#options.models
    const models: FaceRestoreModel[] = []
    for (const model of faceRestoreModelManifest().models)
      if (model.runsOn.includes(FaceRestoreRunsOn.Server)) models.push(model)
    return models
  }

  #model(name: string): FaceRestoreModel {
    const model = this.#models().find((candidate) => candidate.name === name)
    if (model === undefined)
      throw new AiEngineError(`There is no face restoration model "${name}".`)
    return model
  }

  async #load(
    model: FaceRestoreModel,
    device: OnnxDevice,
  ): Promise<Placed<FaceRestoreSession>> {
    const { modelsRoot } = this.#options
    const install = this.#options.install ?? installFaceRestoreModel
    const create = this.#options.createSession ?? onnxRuntimeFaceRestoreSession
    const paths = await install(modelsRoot, model)
    try {
      const session = await create(paths, device, model)
      return { session, device, release: () => session.release() }
    } catch (error) {
      throw toolFailed(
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
    const settings = settingsOf(batch)
    const model = this.#model(settings.model)
    const results: AiImageResult[] = []
    const total = batch.requests.length
    for (const [index, request] of batch.requests.entries()) {
      const picture = await this.#read(request)
      const pixels = await this.#sessions.run(
        model.name,
        model.gpuBytes,
        (device) => this.#load(model, device),
        (placed) =>
          this.#restored(placed, model, picture, settings.strength, {
            isCancelled,
            onProgress: (fraction) => onProgress((index + fraction) / total),
          }),
        onCpu,
      )
      if (isCancelled()) throw new AiCancelledError()
      results.push(
        await this.#write(request, pixels, picture.width, picture.height),
      )
    }
    onProgress(1)
    return results
  }

  async #read(
    request: AiImageRequest,
  ): Promise<{ pixels: Uint8Array; width: number; height: number }> {
    const { data, info } = await sharp(request.input)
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

  async #restored(
    { session, device }: Placed<FaceRestoreSession>,
    model: FaceRestoreModel,
    picture: { pixels: Uint8Array; width: number; height: number },
    strength: number,
    progress: { isCancelled: () => boolean; onProgress: AiProgressListener },
  ): Promise<Uint8Array> {
    try {
      return await restoredFaces(
        model,
        picture,
        strength / FACE_RESTORE_STRENGTH.max,
        {
          detect: (input) => session.detect(input),
          restore: (input) => session.restore(input),
          beforeFace: () => {
            if (progress.isCancelled()) throw new AiCancelledError()
          },
          onWork: progress.onProgress,
        },
      )
    } catch (error) {
      if (error instanceof AiCancelledError || error instanceof AiEngineError)
        throw error
      throw toolFailed(
        `${model.description} failed while running on ${where(device)}`,
        error,
      )
    }
  }

  async #write(
    request: AiImageRequest,
    pixels: Uint8Array,
    width: number,
    height: number,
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
