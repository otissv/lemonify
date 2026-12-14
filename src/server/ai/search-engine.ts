import { readFile } from 'node:fs/promises'
import sharp from 'sharp'

import { BpeTokenizer } from '@/lib/ai/bpe-tokenizer'
import { installSearchModel } from '@/lib/ai/onnx-models'
import type { SearchModelPaths } from '@/lib/ai/onnx-models'
import { defaultSearchModel } from '@/lib/ai/search-catalogue'
import type { SearchModel } from '@/lib/ai/search-catalogue'

import { AiEngineError } from './ai-engine.ts'
import { onnxRuntimeSearchSessions } from './search-session.ts'

const RGB = 3
const FAILED = 'Search by meaning failed.'

/** The picture file could not be read as a picture, so it can never be found by meaning; the model itself is fine. */
export class UnreadablePictureError extends Error {
  constructor(options?: ErrorOptions) {
    super('The picture could not be read for search by meaning.', options)
    this.name = 'UnreadablePictureError'
  }
}

/** A loaded model of search by meaning: takes its input, gives the numbers of each item. */
export interface SearchSession<Input> {
  run(input: Input): Promise<Float32Array>
  /** Frees the model's native memory; the session is not used again. */
  release(): Promise<void>
}

/** Loads the picture and text models of search (AI tools decision 77); on the CPU (decision 78). */
export interface SearchSessionFactories {
  picture(
    file: string,
    model: SearchModel,
  ): Promise<SearchSession<Float32Array>>
  text(file: string, model: SearchModel): Promise<SearchSession<BigInt64Array>>
}

/** Works out the numbers that search by meaning compares (AI tools decisions 77 and 78). */
export interface SearchEngine {
  /** The model the numbers come from; numbers of different models are never compared. */
  readonly model: SearchModel
  /** A picture file's numbers, of unit length. */
  picture(file: string): Promise<Float32Array>
  /** A search text's numbers, of unit length. */
  text(text: string): Promise<Float32Array>
  /** Frees the loaded models; the engine is not used again. */
  close(): Promise<void>
}

export interface OnnxSearchEngineOptions {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  /** The pinned catalogue's model unless a test gives its own. */
  model?: SearchModel
  /** Downloads the model's files on first use, checked by SHA-256 (decision 6). */
  install?: (root: string, model: SearchModel) => Promise<SearchModelPaths>
  sessions?: SearchSessionFactories
  /** Reads the tokenizer file; the file on disk unless a test gives its own. */
  readTokenizer?: (file: string) => Promise<unknown>
}

function failed(detail: string, cause: unknown): AiEngineError {
  const reason = cause instanceof Error ? cause.message : String(cause)
  return new AiEngineError(FAILED, { cause, detail: `${detail} ${reason}` })
}

/** The numbers scaled to unit length, so comparing two is a dot product. */
export function unitLength(
  values: Float32Array,
  dimensions: number,
): Float32Array {
  if (values.length !== dimensions)
    throw new AiEngineError(FAILED, {
      detail: `The search model gave ${values.length} numbers, not ${dimensions}.`,
    })
  let sum = 0
  for (const value of values) sum += value * value
  const length = Math.sqrt(sum)
  if (!Number.isFinite(length) || length === 0)
    throw new AiEngineError(FAILED, {
      detail: 'The search model gave numbers that cannot be compared.',
    })
  const scaled = new Float32Array(dimensions)
  for (const [index, value] of values.entries()) scaled[index] = value / length
  return scaled
}

/** The picture as the model takes it: upright, flattened on white, stretched to its square, normalised per channel, laid out NCHW. */
export async function searchPictureInput(
  file: string,
  model: SearchModel,
): Promise<Float32Array> {
  const { size, mean, std } = model.picture.input
  const { data, info } = await sharp(file)
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(size, size, { fit: 'fill', kernel: 'cubic' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
    .catch((error: unknown) => {
      throw new UnreadablePictureError({ cause: error })
    })
  if (info.channels !== RGB || info.width !== size || info.height !== size)
    throw new UnreadablePictureError()
  const plane = size * size
  const input = new Float32Array(RGB * plane)
  for (let pixel = 0; pixel < plane; pixel += 1) {
    for (let channel = 0; channel < RGB; channel += 1) {
      const value = (data[pixel * RGB + channel] ?? 0) / 255
      input[channel * plane + pixel] =
        (value - (mean[channel] ?? 0)) / (std[channel] ?? 1)
    }
  }
  return input
}

/** A value loaded once on first use and shared by every caller; a load that fails is tried again next time. */
class Lazy<T> {
  #loading: Promise<T> | undefined
  readonly #load: () => Promise<T>

  constructor(load: () => Promise<T>) {
    this.#load = load
  }

  get(): Promise<T> {
    this.#loading ??= this.#load().catch((error: unknown) => {
      this.#loading = undefined
      throw error
    })
    return this.#loading
  }

  /** What was loaded, if it loaded, and forgets it. */
  async take(): Promise<T | undefined> {
    const loading = this.#loading
    this.#loading = undefined
    return loading?.catch(() => undefined)
  }
}

type TextModel = {
  session: SearchSession<BigInt64Array>
  tokenizer: BpeTokenizer
}

/**
 * Search by meaning's engine (AI tools decisions 77 and 78): SigLIP 2's
 * picture and text models on ONNX Runtime on the CPU. The files are
 * downloaded the first time either is needed, and each model is loaded once
 * per process when it is first needed, so a worker that only works out
 * pictures never loads the text model.
 */
export class OnnxSearchEngine implements SearchEngine {
  readonly model: SearchModel
  readonly #options: OnnxSearchEngineOptions
  readonly #files: Lazy<SearchModelPaths>
  readonly #picture: Lazy<SearchSession<Float32Array>>
  readonly #text: Lazy<TextModel>

  constructor(options: OnnxSearchEngineOptions) {
    this.#options = options
    this.model = options.model ?? defaultSearchModel()
    const sessions = options.sessions ?? onnxRuntimeSearchSessions
    const install = options.install ?? installSearchModel
    const readTokenizer =
      options.readTokenizer ??
      (async (file: string) =>
        JSON.parse(await readFile(file, 'utf8')) as unknown)
    this.#files = new Lazy(() => install(options.modelsRoot, this.model))
    this.#picture = new Lazy(async () =>
      sessions.picture((await this.#files.get()).picture, this.model),
    )
    this.#text = new Lazy(async () => {
      const files = await this.#files.get()
      const tokenizer = BpeTokenizer.fromJson(
        await readTokenizer(files.tokenizer),
      )
      return { session: await sessions.text(files.text, this.model), tokenizer }
    })
  }

  async picture(file: string): Promise<Float32Array> {
    const session = await this.#load(
      this.#picture,
      'The search picture model could not be loaded.',
    )
    const input = await searchPictureInput(file, this.model)
    try {
      return unitLength(await session.run(input), this.model.dimensions)
    } catch (error) {
      if (error instanceof AiEngineError) throw error
      throw failed('The search picture model failed.', error)
    }
  }

  async text(text: string): Promise<Float32Array> {
    const { session, tokenizer } = await this.#load(
      this.#text,
      'The search text model could not be loaded.',
    )
    const written = this.model.text.lowercase ? text.toLowerCase() : text
    const ids = BigInt64Array.from(tokenizer.encode(written), (id) =>
      BigInt(id),
    )
    try {
      return unitLength(await session.run(ids), this.model.dimensions)
    } catch (error) {
      if (error instanceof AiEngineError) throw error
      throw failed('The search text model failed.', error)
    }
  }

  async close(): Promise<void> {
    const picture = await this.#picture.take()
    const text = await this.#text.take()
    await picture?.release()
    await text?.session.release()
  }

  async #load<T>(lazy: Lazy<T>, detail: string): Promise<T> {
    try {
      return await lazy.get()
    } catch (error) {
      throw failed(
        `${detail} Check that ${this.#options.modelsRoot} can be written and the model files downloaded.`,
        error,
      )
    }
  }
}
