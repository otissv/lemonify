import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

import { AI_TOOLS } from '@/features/ai/ai-tools'
import type { OnnxMaskSettings } from '@/features/ai/ai-tools'
import { matteFromOutput, modelInput, modelSize } from '@/lib/ai/matte'
import type { PlaneSize } from '@/lib/ai/matte'
import { OnnxRunsOn, onnxModelManifest } from '@/lib/ai/onnx-catalogue'
import type { OnnxModel } from '@/lib/ai/onnx-catalogue'
import { installOnnxModel } from '@/lib/ai/onnx-models'
import { WEBGPU_MAX_SPLIT_OUTPUTS, narrowWideSplits } from '@/lib/ai/onnx-graph'

import type { OnnxDevice } from '../config/config.ts'
import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import type {
  AiBatch,
  AiEngine,
  AiImageResult,
  AiProgressListener,
  RunningAi,
} from './ai-engine.ts'

const RGBA = 4

/** A loaded model: takes the input tensor at `size`, gives the output plane at the same size. */
export interface OnnxSession {
  run(input: Float32Array, size: PlaneSize): Promise<Float32Array>
  /** Frees the model's native memory; the session is not used again. */
  release(): Promise<void>
}

export type OnnxSessionFactory = (
  file: string,
  device: OnnxDevice,
  model: OnnxModel,
) => Promise<OnnxSession>

export interface OnnxEngineOptions {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  device: OnnxDevice
  /** The catalogue; the pinned one unless a test gives its own. */
  models?: ReadonlyArray<OnnxModel>
  /** Downloads a model on first use, checked by SHA-256 (decision 6). */
  install?: (root: string, model: OnnxModel) => Promise<string>
  createSession?: OnnxSessionFactory
}

/** The person is told only that the tool failed; what failed, the advice and the runtime's own words go to the log. */
function toolFailed(
  model: OnnxModel,
  detail: string,
  cause: unknown,
): AiEngineError {
  const reason = cause instanceof Error ? cause.message : String(cause)
  return new AiEngineError(`${AI_TOOLS[model.tool].label} failed.`, {
    cause,
    detail: `${detail} ${reason}`,
  })
}

function deviceAdvice(device: OnnxDevice): { where: string; advice: string } {
  if (device === 'cpu') return { where: 'the CPU', advice: '' }
  return {
    where: 'the GPU',
    advice:
      ' Check that the GPU driver supports Vulkan, or run on the CPU with LEMONIFY_ONNX_DEVICE=cpu.',
  }
}

/** ONNX Runtime for Node: WebGPU through Dawn on Vulkan (decision 2), or the CPU. */
const onnxRuntimeSession: OnnxSessionFactory = async (file, device, model) => {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  const ort = await import('onnxruntime-node')
  const bytes = new Uint8Array(await readFile(file))
  const graph =
    device === 'webgpu'
      ? narrowWideSplits(bytes, WEBGPU_MAX_SPLIT_OUTPUTS)
      : bytes
  const session = await ort.InferenceSession.create(graph, {
    executionProviders: [device],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  })
  return {
    async run(input, { width, height }) {
      const tensor = new ort.Tensor('float32', input, [1, 3, height, width])
      try {
        const outputs = await session.run({ [model.input.name]: tensor })
        const output = outputs[model.output.name]
        if (output === undefined || !(output.data instanceof Float32Array))
          throw new AiEngineError(
            `${model.description} gave no ${model.output.name} output.`,
          )
        const data = output.data
        output.dispose()
        return data
      } finally {
        tensor.dispose()
      }
    },
    release: () => session.release(),
  }
}

function settingsModel(batch: AiBatch): string {
  const settings = batch.settings as Partial<OnnxMaskSettings>
  return settings.model ?? ''
}

/**
 * The engine of the tools after Upscale (AI tools decision 2): each picture
 * is read as RGBA, given to the model at its own size, and its matte written
 * as a one-channel PNG at the picture's size. A model is downloaded the
 * first time it is used and loaded once per process, then kept for the
 * batches after, until the engine is closed.
 */
export class OnnxEngine implements AiEngine {
  readonly #options: OnnxEngineOptions
  readonly #sessions = new Map<string, Promise<OnnxSession>>()

  constructor(options: OnnxEngineOptions) {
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

  #model(batch: AiBatch): OnnxModel {
    const name = settingsModel(batch)
    const models = this.#options.models ?? onnxModelManifest().models
    const model = models.find(
      (candidate) =>
        candidate.tool === batch.tool &&
        candidate.name === name &&
        candidate.runsOn.includes(OnnxRunsOn.Server),
    )
    if (model === undefined)
      throw new AiEngineError(`There is no model "${name}" for ${batch.tool}.`)
    return model
  }

  async #session(model: OnnxModel): Promise<OnnxSession> {
    const loaded = this.#sessions.get(model.name)
    if (loaded !== undefined) return loaded
    const loading = this.#load(model)
    this.#sessions.set(model.name, loading)
    loading.catch(() => this.#sessions.delete(model.name))
    return loading
  }

  async #load(model: OnnxModel): Promise<OnnxSession> {
    const { modelsRoot, device } = this.#options
    const install = this.#options.install ?? installOnnxModel
    const create = this.#options.createSession ?? onnxRuntimeSession
    const file = await install(modelsRoot, model)
    try {
      return await create(file, device, model)
    } catch (error) {
      const { where, advice } = deviceAdvice(device)
      throw toolFailed(
        model,
        `Lemonify could not load ${model.description} on ${where}.${advice}`,
        error,
      )
    }
  }

  async #infer(
    session: OnnxSession,
    model: OnnxModel,
    input: Float32Array,
    size: PlaneSize,
  ): Promise<Float32Array> {
    try {
      return await session.run(input, size)
    } catch (error) {
      if (error instanceof AiEngineError) throw error
      const { where, advice } = deviceAdvice(this.#options.device)
      throw toolFailed(
        model,
        `${model.description} failed while running on ${where}.${advice}`,
        error,
      )
    }
  }

  async #execute(
    batch: AiBatch,
    onProgress: AiProgressListener,
    isCancelled: () => boolean,
  ): Promise<ReadonlyArray<AiImageResult>> {
    const model = this.#model(batch)
    if (isCancelled()) throw new AiCancelledError()
    const session = await this.#session(model)
    const done: AiImageResult[] = []
    for (const request of batch.requests) {
      if (isCancelled()) throw new AiCancelledError()
      const { data, info } = await sharp(request.input)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      if (info.channels !== RGBA)
        throw new AiEngineError('The picture could not be read as RGBA.')
      const pixels = new Uint8Array(
        data.buffer,
        data.byteOffset,
        data.byteLength,
      )
      const output = await this.#infer(
        session,
        model,
        modelInput(pixels, info.width, info.height, model),
        modelSize(model, info.width, info.height),
      )
      const greys = matteFromOutput(
        output,
        model,
        pixels,
        info.width,
        info.height,
      )
      const png = await sharp(greys, {
        raw: { width: info.width, height: info.height, channels: 1 },
      })
        .toColourspace('b-w')
        .png()
        .toBuffer()
      await writeFile(request.output, png)
      done.push({ id: request.id, width: info.width, height: info.height })
      onProgress(done.length / batch.requests.length)
    }
    return done
  }
}
