import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './low-light-models.json' with { type: 'json' }

/**
 * The catalogue of low-light models (AI tools decisions 71 and 72), read by
 * the server and the browser alike: each model's file and licence file,
 * pinned by SHA-256, its licence, and the square it is run on. The model
 * takes RGB in 0 to 1 and gives the brightened picture the same way; a whole
 * photo needs more graphics memory than a 10 GB GPU has, so pictures go
 * through in overlapping squares (decision 73, `image-tiles.ts`). The same
 * file runs on the server and in the browser (decision 74), which gets it
 * from this site.
 */
const tensorName = z.string().min(1)

/** Where a model runs: the server's GPU worker, or the browser on WebGPU. */
export enum LowLightRunsOn {
  Server = 'server',
  Browser = 'browser',
}

export const lowLightModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.literal(AiToolId.LowLight),
  description: z.string().min(1),
  runsOn: z.array(z.enum(LowLightRunsOn)).min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the model and its licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  file: pinnedFileSchema,
  gpuBytes: gpuBytesSchema,
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
  /** The square the picture goes through the model in, as RGB planes in 0 to 1. */
  input: z.strictObject({
    name: tensorName,
    tile: z.number().int().positive(),
  }),
  /** The brightened square, as RGB planes in 0 to 1. */
  output: z.strictObject({ name: tensorName }),
})
export type LowLightModel = z.infer<typeof lowLightModelSchema>

export const lowLightModelManifestSchema = z.strictObject({
  models: z.array(lowLightModelSchema).min(1),
})
export type LowLightModelManifest = z.infer<typeof lowLightModelManifestSchema>

let manifest: LowLightModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function lowLightModelManifest(): LowLightModelManifest {
  manifest ??= lowLightModelManifestSchema.parse(manifestJson)
  return manifest
}

/** The models that run in `place`. */
export function lowLightModelsFor(place: LowLightRunsOn): LowLightModel[] {
  const models: LowLightModel[] = []
  for (const model of lowLightModelManifest().models)
    if (model.runsOn.includes(place)) models.push(model)
  return models
}

export function findLowLightModel(
  name: string,
  place: LowLightRunsOn,
): LowLightModel | undefined {
  return lowLightModelsFor(place).find((model) => model.name === name)
}

/** The model a new step starts with in `place`: the first the catalogue lists there. Throws when there is none. */
export function defaultLowLightModel(place: LowLightRunsOn): LowLightModel {
  const [first] = lowLightModelsFor(place)
  if (first === undefined) throw new RangeError('No low-light model runs here.')
  return first
}

/** The model's file by its name, which the browser fetches; undefined for any other name. */
export function lowLightModelFile(
  model: LowLightModel,
  name: string,
): PinnedFile | undefined {
  return model.file.name === name ? model.file : undefined
}
