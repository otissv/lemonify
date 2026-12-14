import { z } from 'zod'

import { modelLicenceSchema, pinnedFileSchema } from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './search-models.json' with { type: 'json' }

/**
 * The catalogue of search-by-meaning models (AI tools decision 77): a picture
 * model and a text model that put pictures and words into the same space of
 * `dimensions` numbers, so a text finds the pictures it describes and a
 * picture finds others like it. Both run on the server's CPU (decision 78),
 * never in the browser (decision 84). Each file is pinned by SHA-256 and kept
 * in one folder below `ONNX_MODELS_ROOT`.
 */
const tensorName = z.string().min(1)
const channels = z.tuple([z.number(), z.number(), z.number()])

export const searchModelSchema = z.strictObject({
  name: z.string().regex(/^[a-z0-9-]+$/),
  description: z.string().min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the models, the tokenizer and the licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  /** How many numbers a picture or a text becomes. */
  dimensions: z.number().int().positive(),
  /** The picture model takes RGB stretched to `size` square, scaled to 0-1 and normalised per channel, laid out NCHW. */
  picture: z.strictObject({
    file: pinnedFileSchema,
    input: z.strictObject({
      name: tensorName,
      size: z.number().int().positive(),
      mean: channels,
      std: z.tuple([
        z.number().positive(),
        z.number().positive(),
        z.number().positive(),
      ]),
    }),
    output: z.strictObject({ name: tensorName }),
  }),
  /** The text model takes the tokenizer's ids as int64. */
  text: z.strictObject({
    file: pinnedFileSchema,
    tokenizer: pinnedFileSchema,
    input: z.strictObject({ name: tensorName }),
    /** The model was trained on lowercase text. */
    lowercase: z.boolean(),
    output: z.strictObject({ name: tensorName }),
  }),
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
})
export type SearchModel = z.infer<typeof searchModelSchema>

export const searchModelManifestSchema = z.strictObject({
  models: z.array(searchModelSchema).min(1),
})
export type SearchModelManifest = z.infer<typeof searchModelManifestSchema>

let manifest: SearchModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function searchModelManifest(): SearchModelManifest {
  manifest ??= searchModelManifestSchema.parse(manifestJson)
  return manifest
}

export function findSearchModel(name: string): SearchModel | undefined {
  return searchModelManifest().models.find((model) => model.name === name)
}

/** The model search uses: the first the catalogue lists. Pictures are worked out again under a new name when it changes. */
export function defaultSearchModel(): SearchModel {
  const [first] = searchModelManifest().models
  if (first === undefined) throw new RangeError('No search model is listed.')
  return first
}

/** Every file of a model, in the order they are downloaded. */
export function searchModelFiles(model: SearchModel): PinnedFile[] {
  return [
    model.picture.file,
    model.text.file,
    model.text.tokenizer,
    model.licenceFile,
  ]
}
