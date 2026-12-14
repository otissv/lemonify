import { z } from 'zod'

import { modelLicenceSchema, pinnedFileSchema } from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './caption-models.json' with { type: 'json' }

/**
 * The catalogue of caption models (AI tools decisions 85 to 91): Florence-2
 * base as four ONNX graphs (picture, word embeddings, encoder and the merged
 * decoder with its cache), its tokenizer and the prompt that asks for one
 * sentence. They run on the server's CPU workers (decision 86), never in the
 * browser. Each file is pinned by SHA-256 and kept in one folder below
 * `ONNX_MODELS_ROOT`; the licence file comes from Microsoft's own repository,
 * as the ONNX repository has none (decision 91).
 */
const tensorName = z.string().min(1)
const tokenId = z.number().int().nonnegative()
const positive = z.number().positive()

export const captionModelSchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9-]+$/),
  description: z.string().min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the graphs, the tokenizer and the licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  /** The picture graph takes RGB stretched to `size` square with a cubic filter, scaled to 0-1 and normalised per channel, laid out NCHW. */
  vision: z.strictObject({
    file: pinnedFileSchema,
    input: z.strictObject({
      name: tensorName,
      size: z.number().int().positive(),
      mean: z.tuple([z.number(), z.number(), z.number()]),
      std: z.tuple([positive, positive, positive]),
    }),
    output: z.strictObject({ name: tensorName }),
  }),
  /** Turns token ids (int64) into the vectors the encoder and decoder read. */
  embed: z.strictObject({
    file: pinnedFileSchema,
    input: z.strictObject({ name: tensorName }),
    output: z.strictObject({ name: tensorName }),
  }),
  /** Reads the picture's vectors followed by the prompt's. */
  encoder: z.strictObject({
    file: pinnedFileSchema,
    input: z.strictObject({ embeddings: tensorName, mask: tensorName }),
    output: z.strictObject({ name: tensorName }),
  }),
  /** One graph for the first step and the cached ones; its cache has `heads` × `headSize` per layer. */
  decoder: z.strictObject({
    file: pinnedFileSchema,
    heads: z.number().int().positive(),
    headSize: z.number().int().positive(),
  }),
  tokenizer: pinnedFileSchema,
  /** The task prompt (decision 87) and its ids, which the tokenizer gives for it with the start and end tokens. */
  prompt: z.strictObject({
    text: z.string().min(1),
    ids: z.array(tokenId).min(1),
  }),
  /** Greedy decoding: `start` begins it, `first` is always the first token, `end` ends it; no run of `noRepeatNgram` tokens is written twice. */
  decoding: z.strictObject({
    start: tokenId,
    first: tokenId,
    end: tokenId,
    maxTokens: z.number().int().positive(),
    noRepeatNgram: z.number().int().min(2),
    /** What the model writes for a picture with nothing it can name, which is no caption. */
    unanswerable: z.string().min(1),
  }),
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
})
export type CaptionModel = z.infer<typeof captionModelSchema>

export const captionModelManifestSchema = z.strictObject({
  models: z.array(captionModelSchema).min(1),
})
export type CaptionModelManifest = z.infer<typeof captionModelManifestSchema>

let manifest: CaptionModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function captionModelManifest(): CaptionModelManifest {
  manifest ??= captionModelManifestSchema.parse(manifestJson)
  return manifest
}

export function findCaptionModel(name: string): CaptionModel | undefined {
  return captionModelManifest().models.find((model) => model.name === name)
}

/** The model captions are written with: the first the catalogue lists. */
export function defaultCaptionModel(): CaptionModel {
  const [first] = captionModelManifest().models
  if (first === undefined) throw new RangeError('No caption model is listed.')
  return first
}

/** Every file of a model, in the order they are downloaded. */
export function captionModelFiles(model: CaptionModel): PinnedFile[] {
  return [
    model.vision.file,
    model.embed.file,
    model.encoder.file,
    model.decoder.file,
    model.tokenizer,
    model.licenceFile,
  ]
}
