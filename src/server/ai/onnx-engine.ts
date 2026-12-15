import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

import { AI_TOOLS } from '@/features/ai/ai-tools'
import type { OnnxMaskSettings } from '@/features/ai/ai-tools'
import {
  FaceSearchCancelledError,
  faceCover,
  findFaces,
  yunetFinder,
} from '@/lib/ai/face-selection'
import { matteFromOutput, modelInput, modelSize } from '@/lib/ai/matte'
import type { PlaneSize } from '@/lib/ai/matte'
import { OnnxRunsOn, onnxModelManifest } from '@/lib/ai/onnx-catalogue'
import type { FaceModel, MatteModel, OnnxModel } from '@/lib/ai/onnx-catalogue'
import { installOnnxModel } from '@/lib/ai/onnx-models'
import { WEBGPU_MAX_SPLIT_OUTPUTS, narrowWideSplits } from '@/lib/ai/onnx-graph'

import type { OnnxDevice } from '../config/config.ts'
import { AiCancelledError, AiEngineError } from './ai-engine.ts'
import type {
  AiBatch,
  AiCpuListener,
  AiEngine,
  AiImageResult,
  AiProgressListener,
  RunningAi,
} from './ai-engine.ts'
import { freeGpuBytes } from './gpu-memory.ts'
import { PlacedSessions } from './placed-sessions.ts'
import type { Placed } from './placed-sessions.ts'

const RGBA = 4

/** What a model gives, each output by name. */
export type OnnxOutputs = Readonly<Record<string, Float32Array>>

/** A loaded model: takes the input tensor at `size` and gives every output. */
export interface OnnxSession {
  run(input: Float32Array, size: PlaneSize): Promise<OnnxOutputs>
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
  /** The free graphics memory now (AI tools decision 49); read from `vulkaninfo` unless a test gives its own. */
  freeGpuBytes?: () => Promise<number | undefined>
}

type PlacedOnnxSession = Placed<OnnxSession>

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
        const planes: Record<string, Float32Array> = {}
        for (const [name, output] of Object.entries(outputs)) {
          const { data } = output
          output.dispose()
          if (!(data instanceof Float32Array))
            throw new AiEngineError(
              `${model.description} gave its ${name} output as ${output.type}, not float32.`,
            )
          planes[name] = data
        }
        return planes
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
 * batches after, until the engine is closed. It is loaded on the GPU when
 * its graphics memory need fits, and on the CPU otherwise or when the GPU
 * runs out of memory (AI tools decision 49).
 */
export class OnnxEngine implements AiEngine {
  readonly #options: OnnxEngineOptions
  readonly #sessions: PlacedSessions<PlacedOnnxSession>

  constructor(options: OnnxEngineOptions) {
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

  async #load(
    model: OnnxModel,
    device: OnnxDevice,
  ): Promise<PlacedOnnxSession> {
    const { modelsRoot } = this.#options
    const install = this.#options.install ?? installOnnxModel
    const create = this.#options.createSession ?? onnxRuntimeSession
    const file = await install(modelsRoot, model)
    try {
      const session = await create(file, device, model)
      return { session, device, release: () => session.release() }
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
    placed: PlacedOnnxSession,
    model: OnnxModel,
    input: Float32Array,
    size: PlaneSize,
  ): Promise<OnnxOutputs> {
    try {
      return await placed.session.run(input, size)
    } catch (error) {
      if (error instanceof AiEngineError) throw error
      const { where, advice } = deviceAdvice(placed.device)
      throw toolFailed(
        model,
        `${model.description} failed while running on ${where}.${advice}`,
        error,
      )
    }
  }

  #run(
    model: OnnxModel,
    input: Float32Array,
    size: PlaneSize,
    onCpu: AiCpuListener,
  ): Promise<OnnxOutputs> {
    return this.#sessions.run(
      model.name,
      model.gpuBytes,
      (device) => this.#load(model, device),
      (placed) => this.#infer(placed, model, input, size),
      onCpu,
    )
  }

  async #matte(
    model: MatteModel,
    pixels: Uint8Array,
    width: number,
    height: number,
    onCpu: AiCpuListener,
  ): Promise<Uint8Array> {
    const input = modelInput(pixels, width, height, model)
    const outputs = await this.#run(
      model,
      input,
      modelSize(model, width, height),
      onCpu,
    )
    const plane = outputs[model.output.name]
    if (plane === undefined)
      throw toolFailed(
        model,
        `${model.description} gave no ${model.output.name} output.`,
        new AiEngineError('The output is missing.'),
      )
    return matteFromOutput(plane, model, pixels, width, height)
  }

  /** The faces, found on the whole picture and on tiles of it (decision 51), each covered by a soft ellipse (decision 53). */
  async #faces(
    model: FaceModel,
    pixels: Uint8Array,
    width: number,
    height: number,
    onCpu: AiCpuListener,
    isCancelled: () => boolean,
  ): Promise<Uint8Array> {
    const { size } = model.input
    const finder = yunetFinder(size, (input) =>
      this.#run(model, input, { width: size, height: size }, onCpu),
    )
    try {
      const faces = await findFaces(pixels, width, height, finder, isCancelled)
      return faceCover(faces, pixels, width, height)
    } catch (error) {
      if (error instanceof FaceSearchCancelledError)
        throw new AiCancelledError()
      if (error instanceof AiEngineError) throw error
      throw toolFailed(
        model,
        `${model.description} gave outputs that could not be read.`,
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
    const model = this.#model(batch)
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
      if (isCancelled()) throw new AiCancelledError()
      const greys =
        model.kind === 'matte'
          ? await this.#matte(model, pixels, info.width, info.height, onCpu)
          : await this.#faces(
              model,
              pixels,
              info.width,
              info.height,
              onCpu,
              isCancelled,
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
