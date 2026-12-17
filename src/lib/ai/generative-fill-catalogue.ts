import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './generative-fill-models.json' with { type: 'json' }

/**
 * The catalogue of generative fill models (AI tools decisions 99 to 108):
 * Kandinsky 2.2 inpaint exported to ONNX as five graphs, published as the
 * `models-kandinsky-1` release (decision 107), the UNet's graph file from
 * `models-kandinsky-2`, repaired for WebGPU (decision 108), with the prior's CLIP
 * tokenizer from its own repository. Each file is pinned by SHA-256 and kept
 * in one folder below `ONNX_MODELS_ROOT`, since a graph finds its weights
 * files beside it by name. Server only (decision 105).
 */
const steps = z.number().int().positive()
const guidance = z.number().positive()

/** A graph and the weights files it reads from beside it. */
const graphSchema = z.strictObject({
  graph: pinnedFileSchema,
  weights: z.array(pinnedFileSchema),
})

/** A graph the server runs on the GPU when there is room (decision 106). */
const gpuGraphSchema = graphSchema.extend({ gpuBytes: gpuBytesSchema })

export const generativeFillModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.literal(AiToolId.GenerativeFill),
  description: z.string().min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding every file of the model. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  /** CLIP's byte-pair tokenizer: the prompt is cut or padded to `length` tokens. */
  tokenizer: z.strictObject({
    vocab: pinnedFileSchema,
    merges: pinnedFileSchema,
    length: z.number().int().positive(),
  }),
  /** CLIP's text encoder: the prompt's embedding and its hidden states. */
  textEncoder: gpuGraphSchema,
  /** The prior: makes a picture embedding from the text, with the CLIP statistics it is scaled by, and the embedding of a blank picture as the negative. */
  prior: gpuGraphSchema.extend({
    steps,
    guidance,
    clipMean: pinnedFileSchema,
    clipStd: pinnedFileSchema,
    blankEmbedding: pinnedFileSchema,
  }),
  /** The inpainting UNet (decision 103). */
  decoder: gpuGraphSchema.extend({ steps, guidance }),
  /** MoVQ, which always runs on the CPU (decision 106). */
  movqEncoder: graphSchema,
  movqDecoder: graphSchema,
  /** The square the crop is scaled to, the smallest crop in the picture's pixels, and how much smaller MoVQ's latents are (decision 102). */
  crop: z.strictObject({
    size: z.number().int().positive(),
    minimum: z.number().int().positive(),
    latentScale: z.number().int().positive(),
  }),
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
})
export type GenerativeFillModel = z.infer<typeof generativeFillModelSchema>

export const generativeFillManifestSchema = z.strictObject({
  models: z.array(generativeFillModelSchema).min(1),
})
export type GenerativeFillManifest = z.infer<
  typeof generativeFillManifestSchema
>

let manifest: GenerativeFillManifest | undefined

/** The pinned catalogue, read and validated once. */
export function generativeFillManifest(): GenerativeFillManifest {
  manifest ??= generativeFillManifestSchema.parse(manifestJson)
  return manifest
}

export function findGenerativeFillModel(
  name: string,
): GenerativeFillModel | undefined {
  return generativeFillManifest().models.find((model) => model.name === name)
}

/** The model generative fill starts with: the catalogue's first. */
export function defaultGenerativeFillModel(): GenerativeFillModel {
  const [first] = generativeFillManifest().models
  if (first === undefined)
    throw new RangeError('The generative fill catalogue has no model.')
  return first
}

/** Every file of the model, in the order they are downloaded. */
export function generativeFillModelFiles(
  model: GenerativeFillModel,
): PinnedFile[] {
  const { tokenizer, textEncoder, prior, decoder, movqEncoder, movqDecoder } =
    model
  return [
    tokenizer.vocab,
    tokenizer.merges,
    textEncoder.graph,
    ...textEncoder.weights,
    prior.graph,
    ...prior.weights,
    prior.clipMean,
    prior.clipStd,
    prior.blankEmbedding,
    decoder.graph,
    ...decoder.weights,
    movqEncoder.graph,
    ...movqEncoder.weights,
    movqDecoder.graph,
    ...movqDecoder.weights,
    model.licenceFile,
  ]
}
