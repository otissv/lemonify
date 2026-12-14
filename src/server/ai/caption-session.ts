import type { CaptionModel } from '@/lib/ai/caption-catalogue'

import { AiEngineError } from './ai-engine.ts'
import type {
  CaptionNetworks,
  CaptionRun,
  LoadCaptionNetworks,
} from './caption-engine.ts'

type Ort = typeof import('onnxruntime-node')
type Session = Awaited<ReturnType<Ort['InferenceSession']['create']>>
type Tensor = InstanceType<Ort['Tensor']>

const PAST = 'past_key_values'
const PRESENT = 'present'
const LOGITS = 'logits'
const DECODER_INPUTS = {
  mask: 'encoder_attention_mask',
  states: 'encoder_hidden_states',
  embeddings: 'inputs_embeds',
  cached: 'use_cache_branch',
} as const

async function loadRuntime(): Promise<Ort> {
  // ONNX Runtime reports usage to Microsoft unless told not to, read when it first loads; Lemonify sends nothing about its users anywhere.
  process.env.ORT_DISABLE_TELEMETRY = '1'
  return import('onnxruntime-node')
}

function cpuSession(ort: Ort, file: string): Promise<Session> {
  return ort.InferenceSession.create(file, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  })
}

function broken(model: CaptionModel, detail: string): AiEngineError {
  return new AiEngineError('Writing a caption failed.', {
    detail: `${model.description} ${detail}`,
  })
}

/** Runs a graph and keeps only the named outputs, freeing the rest. */
async function runKeeping(
  session: Session,
  feed: Record<string, Tensor>,
  keep: (name: string) => boolean,
): Promise<Map<string, Tensor>> {
  const outputs = await session.run(feed)
  const kept = new Map<string, Tensor>()
  for (const [name, tensor] of Object.entries(outputs)) {
    if (keep(name)) kept.set(name, tensor)
    else tensor.dispose()
  }
  return kept
}

function float32Of(
  tensor: Tensor | undefined,
  model: CaptionModel,
  name: string,
): Float32Array {
  const data = tensor?.data
  if (!(data instanceof Float32Array))
    throw broken(model, `gave no float32 ${name}.`)
  return data
}

/** Florence-2's four graphs on ONNX Runtime for Node, on the CPU (AI tools decision 86). */
class OrtCaptionNetworks implements CaptionNetworks {
  readonly #ort: Ort
  readonly #model: CaptionModel
  readonly #vision: Session
  readonly #embed: Session
  readonly #encoder: Session
  readonly #decoder: Session

  constructor(
    ort: Ort,
    model: CaptionModel,
    sessions: [Session, Session, Session, Session],
  ) {
    this.#ort = ort
    this.#model = model
    ;[this.#vision, this.#embed, this.#encoder, this.#decoder] = sessions
  }

  /** The vectors of token ids: [1, ids, width]. */
  async embed(ids: ReadonlyArray<number>): Promise<Tensor> {
    const { input, output } = this.#model.embed
    const feed = new this.#ort.Tensor(
      'int64',
      BigInt64Array.from(ids, (id) => BigInt(id)),
      [1, ids.length],
    )
    try {
      const kept = await runKeeping(
        this.#embed,
        { [input.name]: feed },
        (name) => name === output.name,
      )
      const embedded = kept.get(output.name)
      if (embedded === undefined)
        throw broken(this.#model, `gave no ${output.name}.`)
      return embedded
    } finally {
      feed.dispose()
    }
  }

  async start(
    pixels: Float32Array,
    prompt: ReadonlyArray<number>,
  ): Promise<CaptionRun> {
    const { vision, encoder } = this.#model
    const size = vision.input.size
    const picture = new this.#ort.Tensor('float32', pixels, [1, 3, size, size])
    let features: Tensor | undefined
    let words: Tensor | undefined
    let joined: Tensor | undefined
    let mask: Tensor | undefined
    try {
      const seen = await runKeeping(
        this.#vision,
        { [vision.input.name]: picture },
        (name) => name === vision.output.name,
      )
      features = seen.get(vision.output.name)
      words = await this.embed(prompt)
      const pictureData = float32Of(features, this.#model, vision.output.name)
      const wordData = float32Of(
        words,
        this.#model,
        this.#model.embed.output.name,
      )
      const width = features?.dims[2] ?? 0
      const length = pictureData.length / width + wordData.length / width
      const together = new Float32Array(pictureData.length + wordData.length)
      together.set(pictureData)
      together.set(wordData, pictureData.length)
      joined = new this.#ort.Tensor('float32', together, [1, length, width])
      mask = new this.#ort.Tensor('int64', new BigInt64Array(length).fill(1n), [
        1,
        length,
      ])
      const read = await runKeeping(
        this.#encoder,
        { [encoder.input.embeddings]: joined, [encoder.input.mask]: mask },
        (name) => name === encoder.output.name,
      )
      const states = read.get(encoder.output.name)
      if (states === undefined)
        throw broken(this.#model, `gave no ${encoder.output.name}.`)
      const run = new OrtCaptionRun(
        this,
        this.#decoder,
        this.#ort,
        this.#model,
        states,
        mask,
      )
      mask = undefined
      return run
    } catch (error) {
      mask?.dispose()
      throw error
    } finally {
      picture.dispose()
      features?.dispose()
      words?.dispose()
      joined?.dispose()
    }
  }

  async release(): Promise<void> {
    await this.#vision.release()
    await this.#embed.release()
    await this.#encoder.release()
    await this.#decoder.release()
  }
}

/** One caption being decoded with the merged decoder and its cache: the first step fills the cache, later steps read it. */
class OrtCaptionRun implements CaptionRun {
  readonly #networks: OrtCaptionNetworks
  readonly #decoder: Session
  readonly #ort: Ort
  readonly #model: CaptionModel
  readonly #states: Tensor
  readonly #mask: Tensor
  readonly #past = new Map<string, Tensor>()
  #first = true

  constructor(
    networks: OrtCaptionNetworks,
    decoder: Session,
    ort: Ort,
    model: CaptionModel,
    states: Tensor,
    mask: Tensor,
  ) {
    this.#networks = networks
    this.#decoder = decoder
    this.#ort = ort
    this.#model = model
    this.#states = states
    this.#mask = mask
    const { heads, headSize } = model.decoder
    for (const name of decoder.inputNames)
      if (name.startsWith(PAST))
        this.#past.set(
          name,
          new ort.Tensor('float32', new Float32Array(0), [
            1,
            heads,
            0,
            headSize,
          ]),
        )
  }

  async next(token: number): Promise<Float32Array> {
    const embedded = await this.#networks.embed([token])
    const cached = new this.#ort.Tensor('bool', [!this.#first], [1])
    try {
      const outputs = await runKeeping(
        this.#decoder,
        {
          [DECODER_INPUTS.mask]: this.#mask,
          [DECODER_INPUTS.states]: this.#states,
          [DECODER_INPUTS.embeddings]: embedded,
          [DECODER_INPUTS.cached]: cached,
          ...Object.fromEntries(this.#past),
        },
        (name) => name === LOGITS || name.startsWith(PRESENT),
      )
      const scores = this.#lastScores(outputs.get(LOGITS))
      outputs.get(LOGITS)?.dispose()
      this.#keepCache(outputs)
      this.#first = false
      return scores
    } finally {
      embedded.dispose()
      cached.dispose()
    }
  }

  async release(): Promise<void> {
    for (const tensor of this.#past.values()) tensor.dispose()
    this.#past.clear()
    this.#states.dispose()
    this.#mask.dispose()
  }

  /** The scores of the token after the last one fed. */
  #lastScores(logits: Tensor | undefined): Float32Array {
    const data = float32Of(logits, this.#model, LOGITS)
    const vocabulary = logits?.dims[2] ?? 0
    if (vocabulary === 0) throw broken(this.#model, 'gave empty logits.')
    return data.slice(data.length - vocabulary)
  }

  /** Keeps the decoder's cache for the next step; the encoder's part is filled once, on the first step. */
  #keepCache(outputs: Map<string, Tensor>): void {
    for (const [name, tensor] of outputs) {
      if (name === LOGITS) continue
      const past = PAST + name.slice(PRESENT.length)
      const keep = this.#first || !past.includes('.encoder.')
      if (!keep || !this.#past.has(past)) {
        tensor.dispose()
        continue
      }
      this.#past.get(past)?.dispose()
      this.#past.set(past, tensor)
    }
  }
}

/** Loads Florence-2's four graphs on the CPU (AI tools decision 86). */
export const onnxRuntimeCaptionNetworks: LoadCaptionNetworks = async (
  paths,
  model,
) => {
  const ort = await loadRuntime()
  const sessions: Session[] = []
  try {
    for (const file of [
      paths.vision,
      paths.embed,
      paths.encoder,
      paths.decoder,
    ])
      sessions.push(await cpuSession(ort, file))
  } catch (error) {
    for (const session of sessions) await session.release()
    throw error
  }
  const [vision, embed, encoder, decoder] = sessions
  if (
    vision === undefined ||
    embed === undefined ||
    encoder === undefined ||
    decoder === undefined
  )
    throw broken(model, 'could not be loaded.')
  return new OrtCaptionNetworks(ort, model, [vision, embed, encoder, decoder])
}
