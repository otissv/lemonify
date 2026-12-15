import type { ClipTokenizer } from '@/lib/ai/clip-tokenizer'
import type { ClipTokens } from '@/lib/ai/clip-tokenizer'
import { DdpmScheduler, UnclipScheduler } from '@/lib/ai/diffusion-schedulers'
import {
  blendKept,
  guidedNoise,
  guidedPrior,
  latentKeep,
  modelPixels,
  picturePixels,
} from '@/lib/ai/generative-fill'
import type { GaussianNoise } from '@/lib/ai/generative-fill'
import type { GenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import type { GenerativeFillModelPaths } from '@/lib/ai/onnx-models'

import { AiEngineError } from './ai-engine.ts'
import type {
  GraphOutputs,
  GraphPlacement,
  GraphTensor,
} from './generative-fill-graphs.ts'

/** MoVQ's latent channels; the UNet takes them twice, and the area once, as its 9 input channels. */
const LATENT_CHANNELS = 4
const RGB = 3

/** What a fill reads once per model: the tokenizer, and the prior's statistics and blank picture embedding. */
export interface FillResources {
  tokenizer: ClipTokenizer
  clipMean: Float32Array
  clipStd: Float32Array
  blankEmbedding: Float32Array
}

/** One fill's model, files, seeded noise and graphs, and `step`, called after each unit of work, which reports progress and stops a cancelled fill. */
export interface FillRun {
  model: GenerativeFillModel
  files: GenerativeFillModelPaths
  resources: FillResources
  noise: GaussianNoise
  graphs: GraphPlacement
  step: () => void
}

/** How many times a fill calls `step`: once per prior and decoder step, and once each for the text, MoVQ's encoding and its decoding. */
export function fillUnits(model: GenerativeFillModel): number {
  return model.prior.steps + model.decoder.steps + 3
}

function floats(data: Float32Array, dims: readonly number[]): GraphTensor {
  return { type: 'float32', data, dims }
}

function int64s(
  values: ArrayLike<number>,
  dims: readonly number[],
): GraphTensor {
  return {
    type: 'int64',
    data: BigInt64Array.from(Array.from(values), BigInt),
    dims,
  }
}

function bools(
  parts: ReadonlyArray<Uint8Array>,
  dims: readonly number[],
): GraphTensor {
  return { type: 'bool', data: Uint8Array.from(joined(...parts)), dims }
}

function joined(...parts: ReadonlyArray<ArrayLike<number>>): Float32Array {
  let length = 0
  for (const part of parts) length += part.length
  const result = new Float32Array(length)
  let at = 0
  for (const part of parts) {
    result.set(part, at)
    at += part.length
  }
  return result
}

function anyOutput(outputs: GraphOutputs, name: string): Float32Array {
  const found = outputs[name]
  if (found === undefined) throw new AiEngineError(`The model gave no ${name}.`)
  return found
}

function output(
  outputs: GraphOutputs,
  name: string,
  length: number,
): Float32Array {
  const found = anyOutput(outputs, name)
  if (found.length !== length)
    throw new AiEngineError(`The model gave a ${name} of an unexpected size.`)
  return found
}

interface TextEmbeddings {
  embeds: Float32Array
  hidden: Float32Array
  hiddenWidth: number
  tokens: [ClipTokens, ClipTokens]
}

/** The prompt's and the empty prompt's CLIP embeddings; the text encoder sees every token, as diffusers runs it. */
async function textEmbeddings(
  run: FillRun,
  prompt: string,
): Promise<TextEmbeddings> {
  const { tokenizer, clipMean } = run.resources
  const tokens: [ClipTokens, ClipTokens] = [
    tokenizer.encode(prompt),
    tokenizer.encode(''),
  ]
  const length = tokenizer.length
  const ids = joined(tokens[0].ids, tokens[1].ids)
  const { textEncoder } = run.model
  const outputs = await run.graphs.run(
    'textEncoder',
    run.files.textEncoder,
    textEncoder.gpuBytes,
    (session) =>
      session.run({
        input_ids: int64s(ids, [2, length]),
        attention_mask: int64s(new Array<number>(2 * length).fill(1), [
          2,
          length,
        ]),
      }),
  )
  const embeds = output(outputs, 'text_embeds', 2 * clipMean.length)
  const hidden = anyOutput(outputs, 'last_hidden_state')
  const hiddenWidth = hidden.length / (2 * length)
  if (!Number.isInteger(hiddenWidth) || hiddenWidth === 0)
    throw new AiEngineError(
      'The model gave a last_hidden_state of an unexpected size.',
    )
  run.step()
  return { embeds, hidden, hiddenWidth, tokens }
}

/** The picture embedding the prior makes from the text, scaled by CLIP's statistics. */
async function priorEmbedding(
  run: FillRun,
  text: TextEmbeddings,
): Promise<Float32Array> {
  const { clipMean, clipStd, tokenizer } = run.resources
  const width = clipMean.length
  const { prior } = run.model
  const scheduler = new UnclipScheduler(prior.steps)
  const timesteps = [...scheduler.timesteps]
  const mask = bools(
    [text.tokens[0].mask, text.tokens[1].mask],
    [2, tokenizer.length],
  )
  let latent: Float32Array = run.noise
    .next(width)
    .map((value) => value * scheduler.initNoiseSigma)
  await run.graphs.run(
    'prior',
    run.files.prior,
    prior.gpuBytes,
    async (session) => {
      for (const [index, t] of timesteps.entries()) {
        const outputs = await session.run({
          hidden_states: floats(joined(latent, latent), [2, width]),
          timestep: int64s([t, t], [2]),
          proj_embedding: floats(text.embeds, [2, width]),
          encoder_hidden_states: floats(text.hidden, [
            2,
            tokenizer.length,
            text.hiddenWidth,
          ]),
          attention_mask: mask,
        })
        const predicted = output(
          outputs,
          'predicted_image_embedding',
          2 * width,
        )
        const guided = guidedPrior(predicted, width, prior.guidance)
        latent = scheduler.step(
          guided,
          t,
          latent,
          timesteps[index + 1],
          run.noise.next(width),
        )
        run.step()
      }
    },
  )
  return latent.map(
    (value, index) => value * (clipStd[index] ?? 0) + (clipMean[index] ?? 0),
  )
}

/** The crop's latents from MoVQ's encoder, which always runs on the CPU (decision 106). */
async function encodedLatents(
  run: FillRun,
  image: Float32Array,
  side: number,
): Promise<Float32Array> {
  const { size } = run.model.crop
  const outputs = await run.graphs.run(
    'movqEncoder',
    run.files.movqEncoder,
    undefined,
    (session) =>
      session.run({ image: floats(modelPixels(image), [1, RGB, size, size]) }),
  )
  run.step()
  return output(outputs, 'latents', LATENT_CHANNELS * side * side)
}

/**
 * The UNet's 50 steps (decision 103) from seeded noise, guided by the picture
 * embedding against the blank picture's, with the picture's own latents put
 * back outside the area after each step, noised to the next step, as
 * diffusers' inpainting pipeline does.
 */
async function denoisedLatents(
  run: FillRun,
  embedding: Float32Array,
  picture: Float32Array,
  keep: Float32Array,
  side: number,
): Promise<Float32Array> {
  const { decoder } = run.model
  const width = embedding.length
  const scheduler = new DdpmScheduler(decoder.steps)
  const timesteps = [...scheduler.timesteps]
  const count = LATENT_CHANNELS * side * side
  const masked = blendKept(keep, picture, new Float32Array(count))
  const start = run.noise
    .next(count)
    .map((value) => value * scheduler.initNoiseSigma)
  const embeds = floats(joined(embedding, run.resources.blankEmbedding), [
    2,
    width,
  ])
  let latents: Float32Array = start
  await run.graphs.run(
    'decoder',
    run.files.decoder,
    decoder.gpuBytes,
    async (session) => {
      for (const [index, t] of timesteps.entries()) {
        const sample = joined(latents, masked, keep)
        const outputs = await session.run({
          sample: floats(joined(sample, sample), [
            2,
            2 * LATENT_CHANNELS + 1,
            side,
            side,
          ]),
          timestep: int64s([t, t], [2]),
          image_embeds: embeds,
        })
        const noise = guidedNoise(
          anyOutput(outputs, 'noise'),
          decoder.guidance,
          side,
          LATENT_CHANNELS,
        )
        latents = scheduler.step(noise, t, latents, run.noise.next(count))
        const next = timesteps[index + 1]
        const original =
          next === undefined
            ? picture
            : scheduler.addNoise(picture, start, next)
        latents = blendKept(keep, original, latents)
        run.step()
      }
    },
  )
  return blendKept(keep, picture, latents)
}

/** The filled crop from MoVQ's decoder, on the CPU, as RGB planes in 0 to 1. */
async function decodedPixels(
  run: FillRun,
  latents: Float32Array,
  side: number,
): Promise<Float32Array> {
  const { size } = run.model.crop
  const outputs = await run.graphs.run(
    'movqDecoder',
    run.files.movqDecoder,
    undefined,
    (session) =>
      session.run({
        latents: floats(latents, [1, LATENT_CHANNELS, side, side]),
      }),
  )
  run.step()
  return picturePixels(output(outputs, 'image', RGB * size * size))
}

/**
 * Generative fill on one crop (AI tools decisions 100 to 104): the prompt's
 * CLIP embeddings, the prior's picture embedding, the crop's latents, the
 * UNet's steps over the area, and the filled crop. `image` is the crop
 * scaled to the model's square as RGB planes in 0 to 1, `mask` the area in
 * that square with 1 where it is; gives the filled square in the same form.
 */
export async function fillCrop(
  run: FillRun,
  prompt: string,
  image: Float32Array,
  mask: Float32Array,
): Promise<Float32Array> {
  const { size, latentScale } = run.model.crop
  const side = size / latentScale
  const text = await textEmbeddings(run, prompt)
  const embedding = await priorEmbedding(run, text)
  const picture = await encodedLatents(run, image, side)
  const keep = latentKeep(mask, size, side)
  const latents = await denoisedLatents(run, embedding, picture, keep, side)
  return decodedPixels(run, latents, side)
}
