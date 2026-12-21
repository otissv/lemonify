import { readFile } from 'node:fs/promises'

import { ByteLevelDecoder } from '@/lib/ai/byte-level-decoder'
import { defaultCaptionModel } from '@/lib/ai/caption-catalogue'
import type { CaptionModel } from '@/lib/ai/caption-catalogue'
import { installCaptionModel } from '@/lib/ai/onnx-models'
import type { CaptionModelPaths } from '@/lib/ai/onnx-models'

import { AiEngineError } from './ai-engine.ts'
import { onnxRuntimeCaptionNetworks } from './caption-session.ts'
import { Lazy } from './lazy.ts'
import { normalisedPicture } from './picture-input.ts'

const FAILED = 'Writing a caption failed.'

/** One caption being written: the encoder has read the picture and the prompt, and the decoder gives the next token's scores. */
export interface CaptionRun {
  /** Feeds the last token written and gives the scores of every token for the next. */
  next(token: number): Promise<Float32Array>
  /** Frees the run's tensors; the run is not used again. */
  release(): Promise<void>
}

/** The loaded graphs of a caption model. */
export interface CaptionNetworks {
  /** Reads the picture (NCHW, normalised) and the prompt's ids, ready to decode. */
  start(
    pixels: Float32Array,
    prompt: ReadonlyArray<number>,
  ): Promise<CaptionRun>
  /** Frees the graphs' native memory; they are not used again. */
  release(): Promise<void>
}

export type LoadCaptionNetworks = (
  paths: CaptionModelPaths,
  model: CaptionModel,
  threads: number,
) => Promise<CaptionNetworks>

/** Writes one-sentence captions of pictures (AI tools decisions 85 to 87). */
export interface CaptionEngine {
  /** The model the captions come from. */
  readonly model: CaptionModel
  /** The picture file's caption, trimmed; empty when the model found nothing to name, as on a plain gradient. */
  caption(file: string): Promise<string>
  /** Frees the loaded model; the engine is not used again. */
  close(): Promise<void>
}

export type OnnxCaptionEngineOptions = {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  /** The threads each model may work with. */
  threads: number
  /** The pinned catalogue's model unless a test gives its own. */
  model?: CaptionModel
  /** Downloads the model's files on first use, checked by SHA-256 (decision 6). */
  install?: (root: string, model: CaptionModel) => Promise<CaptionModelPaths>
  networks?: LoadCaptionNetworks
  /** Reads the tokenizer file; the file on disk unless a test gives its own. */
  readTokenizer?: (file: string) => Promise<unknown>
}

function failed(detail: string, cause: unknown): AiEngineError {
  const reason = cause instanceof Error ? cause.message : String(cause)
  return new AiEngineError(FAILED, { cause, detail: `${detail} ${reason}` })
}

/** The tokens that would write, after `written`, a run of `length` tokens already written. */
function repeatingTokens(
  written: ReadonlyArray<number>,
  length: number,
): Set<number> {
  const blocked = new Set<number>()
  const prefix = length - 1
  if (written.length < prefix) return blocked
  const tail = written.slice(written.length - prefix)
  for (let at = 0; at + prefix < written.length; at += 1) {
    let same = true
    for (let offset = 0; offset < prefix && same; offset += 1)
      same = written[at + offset] === tail[offset]
    const following = written[at + prefix]
    if (same && following !== undefined) blocked.add(following)
  }
  return blocked
}

/** The likeliest next token that writes no run of `noRepeatNgram` tokens a second time. */
export function nextToken(
  scores: Float32Array,
  written: ReadonlyArray<number>,
  noRepeatNgram: number,
): number {
  const blocked = repeatingTokens(written, noRepeatNgram)
  let best = -1
  let bestScore = Number.NEGATIVE_INFINITY
  for (const [token, score] of scores.entries()) {
    if (blocked.has(token) || !(score > bestScore)) continue
    best = token
    bestScore = score
  }
  if (best < 0)
    throw new AiEngineError(FAILED, {
      detail: 'The model gave no usable token.',
    })
  return best
}

/** Greedy decoding as the model's own settings ask (decision 87): every id written, the start token first. */
export async function generateCaption(
  run: CaptionRun,
  decoding: CaptionModel['decoding'],
): Promise<number[]> {
  const written = [decoding.start]
  for (let step = 0; step < decoding.maxTokens; step += 1) {
    const last = written[written.length - 1] ?? decoding.start
    const scores = await run.next(last)
    const token =
      step === 0
        ? decoding.first
        : nextToken(scores, written, decoding.noRepeatNgram)
    written.push(token)
    if (step > 0 && token === decoding.end) break
  }
  return written
}

type LoadedModel = { networks: CaptionNetworks; tokens: ByteLevelDecoder }

/**
 * Captions' engine (AI tools decisions 85 to 87): Florence-2 base on ONNX
 * Runtime on the CPU, asked for one sentence. The files are downloaded the
 * first time a caption is needed and the graphs loaded once per process.
 */
export class OnnxCaptionEngine implements CaptionEngine {
  readonly model: CaptionModel
  readonly #modelsRoot: string
  readonly #loaded: Lazy<LoadedModel>

  constructor(options: OnnxCaptionEngineOptions) {
    this.model = options.model ?? defaultCaptionModel()
    this.#modelsRoot = options.modelsRoot
    const install = options.install ?? installCaptionModel
    const load = options.networks ?? onnxRuntimeCaptionNetworks
    const readTokenizer =
      options.readTokenizer ??
      (async (file: string) =>
        JSON.parse(await readFile(file, 'utf8')) as unknown)
    this.#loaded = new Lazy(async () => {
      const paths = await install(options.modelsRoot, this.model)
      const tokens = ByteLevelDecoder.fromJson(
        await readTokenizer(paths.tokenizer),
      )
      const networks = await load(paths, this.model, options.threads)
      return { networks, tokens }
    })
  }

  async caption(file: string): Promise<string> {
    const pixels = await normalisedPicture(file, this.model.vision.input)
    const { networks, tokens } = await this.#load()
    let ids: number[]
    try {
      const run = await networks.start(pixels, this.model.prompt.ids)
      try {
        ids = await generateCaption(run, this.model.decoding)
      } finally {
        await run.release()
      }
    } catch (error) {
      if (error instanceof AiEngineError) throw error
      throw failed(`${this.model.description} failed.`, error)
    }
    const caption = tokens.decode(ids).trim()
    return caption === this.model.decoding.unanswerable ? '' : caption
  }

  async close(): Promise<void> {
    const loaded = await this.#loaded.take()
    await loaded?.networks.release()
  }

  async #load(): Promise<LoadedModel> {
    try {
      return await this.#loaded.get()
    } catch (error) {
      throw failed(
        `The caption model could not be loaded. Check that ${this.#modelsRoot} can be written and the model files downloaded.`,
        error,
      )
    }
  }
}
