import { readFile, writeFile } from 'node:fs/promises'
import sharp from 'sharp'

import {
  AI_TOOLS,
  AiToolId,
  GenerativeFillSettingsSchema,
} from '@/features/ai/ai-tools'
import type { GenerativeFillSettings } from '@/features/ai/ai-tools'
import { NOTHING_TO_FILL } from '@/features/ai/generative-fill'
import { ClipTokenizer } from '@/lib/ai/clip-tokenizer'
import { GaussianNoise } from '@/lib/ai/generative-fill'
import { generativeFillManifest } from '@/lib/ai/generative-fill-catalogue'
import type { GenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import {
  areaBounds,
  inpaintCrop,
  inpaintFill,
  inpaintTensors,
} from '@/lib/ai/inpaint'
import { installGenerativeFillModel } from '@/lib/ai/onnx-models'
import type { GenerativeFillModelPaths } from '@/lib/ai/onnx-models'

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
import { GraphPlacement } from './generative-fill-graphs.ts'
import type { GraphLoader } from './generative-fill-graphs.ts'
import { fillCrop, fillUnits } from './generative-fill-pipeline.ts'
import type { FillResources, FillRun } from './generative-fill-pipeline.ts'
import { onnxRuntimeGraph } from './generative-fill-session.ts'
import { freeGpuBytes } from './gpu-memory.ts'
import { AreaOffPictureError, storedAreaGreys } from './stored-area.ts'

const RGBA = 4
const LABEL = AI_TOOLS[AiToolId.GenerativeFill].label

export interface GenerativeFillEngineOptions {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  device: OnnxDevice
  /** The catalogue; the pinned one unless a test gives its own. */
  models?: ReadonlyArray<GenerativeFillModel>
  /** Downloads the model on first use, checked by SHA-256 (decision 6). */
  install?: (
    root: string,
    model: GenerativeFillModel,
  ) => Promise<GenerativeFillModelPaths>
  loadGraph?: GraphLoader
  /** The free graphics memory now (AI tools decision 49); read from `vulkaninfo` unless a test gives its own. */
  freeGpuBytes?: () => Promise<number | undefined>
}

/** The model's files, and what is read from them once. */
interface Prepared {
  files: GenerativeFillModelPaths
  resources: FillResources
}

function settingsOf(batch: AiBatch): GenerativeFillSettings {
  const parsed = GenerativeFillSettingsSchema.safeParse(batch.settings)
  if (!parsed.success)
    throw new AiEngineError(`Those are not ${LABEL} settings.`)
  return parsed.data
}

async function floatsIn(file: string): Promise<Float32Array> {
  const bytes = await readFile(file)
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new Float32Array(copy.buffer)
}

async function resourcesOf(
  files: GenerativeFillModelPaths,
  length: number,
): Promise<FillResources> {
  const tokenizer = ClipTokenizer.fromFiles(
    await readFile(files.vocab, 'utf8'),
    await readFile(files.merges, 'utf8'),
    length,
  )
  const clipMean = await floatsIn(files.clipMean)
  const clipStd = await floatsIn(files.clipStd)
  const blankEmbedding = await floatsIn(files.blankEmbedding)
  if (
    clipStd.length !== clipMean.length ||
    blankEmbedding.length !== clipMean.length
  )
    throw new AiEngineError(`${LABEL}'s embedding files do not match.`)
  return { tokenizer, clipMean, clipStd, blankEmbedding }
}

function failed(error: unknown): unknown {
  if (error instanceof AiCancelledError || error instanceof AiEngineError)
    return error
  const reason = error instanceof Error ? error.message : String(error)
  return new AiEngineError(`${LABEL} failed.`, { cause: error, detail: reason })
}

/**
 * Generative fill's engine (AI tools decisions 99 to 106): Kandinsky 2.2
 * inpaint on ONNX Runtime in the GPU worker. The model is downloaded the
 * first time it is used; its tokenizer and embeddings are read once, and each
 * graph is loaded only while it runs (decision 101). Each picture is filled
 * in one square crop around its area, scaled to 768 and back (decision 102),
 * and the fill written as an RGBA PNG the size of that crop, opaque only
 * where the area is.
 */
export class GenerativeFillEngine implements AiEngine {
  readonly #options: GenerativeFillEngineOptions
  readonly #prepared = new Map<string, Promise<Prepared>>()

  constructor(options: GenerativeFillEngineOptions) {
    this.#options = options
  }

  run(
    batch: AiBatch,
    onProgress: AiProgressListener,
    onCpu: AiCpuListener = () => {},
  ): RunningAi {
    let cancelled = false
    const result = this.#execute(
      batch,
      onProgress,
      onCpu,
      () => cancelled,
    ).catch((error: unknown) => {
      throw failed(error)
    })
    return {
      result,
      cancel: () => {
        cancelled = true
      },
    }
  }

  async close(): Promise<void> {
    this.#prepared.clear()
  }

  #model(name: string): GenerativeFillModel {
    const models = this.#options.models ?? generativeFillManifest().models
    const model = models.find((candidate) => candidate.name === name)
    if (model === undefined)
      throw new AiEngineError(`There is no generative fill model "${name}".`)
    return model
  }

  #prepare(model: GenerativeFillModel): Promise<Prepared> {
    const kept = this.#prepared.get(model.name)
    if (kept !== undefined) return kept
    const install = this.#options.install ?? installGenerativeFillModel
    const preparing = (async () => {
      const files = await install(this.#options.modelsRoot, model)
      return {
        files,
        resources: await resourcesOf(files, model.tokenizer.length),
      }
    })()
    this.#prepared.set(model.name, preparing)
    preparing.catch(() => this.#prepared.delete(model.name))
    return preparing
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
    const total = batch.requests.length
    for (const request of batch.requests) {
      if (isCancelled()) throw new AiCancelledError()
      const part = (fraction: number): void =>
        onProgress((done.length + fraction) / total)
      done.push(
        await this.#fill(model, settings, request, {
          onProgress: part,
          onCpu,
          isCancelled,
        }),
      )
      onProgress(done.length / total)
    }
    return done
  }

  async #fill(
    model: GenerativeFillModel,
    settings: GenerativeFillSettings,
    request: AiImageRequest,
    listeners: {
      onProgress: AiProgressListener
      onCpu: AiCpuListener
      isCancelled: () => boolean
    },
  ): Promise<AiImageResult> {
    const { data, info } = await sharp(request.input)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    if (info.channels !== RGBA)
      throw new AiEngineError('The picture could not be read as RGBA.')
    const { width, height } = info
    const pixels = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    const greys = await this.#greys(settings, width, height)
    const bounds = areaBounds(greys, width, height)
    if (bounds === undefined) throw new AiEngineError(NOTHING_TO_FILL)
    const crop = inpaintCrop(bounds, { width, height }, model.crop)
    const { size } = model.crop
    const { image, mask } = inpaintTensors(
      pixels,
      width,
      height,
      greys,
      crop,
      size,
    )
    const prepared = await this.#prepare(model)
    const filled = await fillCrop(
      this.#run(model, prepared, settings.seed, listeners),
      settings.prompt,
      image,
      mask,
    )
    const fill = inpaintFill(filled, crop, greys, width, { size, max: 1 })
    const png = await sharp(Buffer.from(fill.data), {
      raw: { width: fill.width, height: fill.height, channels: RGBA },
    })
      .png()
      .toBuffer()
    await writeFile(request.output, png)
    return { id: request.id, width: fill.width, height: fill.height }
  }

  async #greys(
    settings: GenerativeFillSettings,
    width: number,
    height: number,
  ): Promise<Uint8Array> {
    try {
      return await storedAreaGreys(settings.area, width, height)
    } catch (error) {
      if (error instanceof AreaOffPictureError)
        throw new AiEngineError(error.message)
      throw error
    }
  }

  #run(
    model: GenerativeFillModel,
    { files, resources }: Prepared,
    seed: number,
    {
      onProgress,
      onCpu,
      isCancelled,
    }: {
      onProgress: AiProgressListener
      onCpu: AiCpuListener
      isCancelled: () => boolean
    },
  ): FillRun {
    const units = fillUnits(model)
    let finished = 0
    const graphs = new GraphPlacement({
      device: this.#options.device,
      load: this.#options.loadGraph ?? onnxRuntimeGraph,
      freeGpuBytes: this.#options.freeGpuBytes ?? freeGpuBytes,
      onCpu,
    })
    return {
      model,
      files,
      resources,
      noise: new GaussianNoise(seed),
      graphs,
      step: () => {
        finished += 1
        onProgress(Math.min(finished / units, 1))
        if (isCancelled()) throw new AiCancelledError()
      },
    }
  }
}
