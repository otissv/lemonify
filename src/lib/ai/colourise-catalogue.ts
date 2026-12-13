import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './colourise-models.json' with { type: 'json' }

/**
 * The catalogue of colourising models (AI tools decision 60), read by the
 * server and the browser alike: each model's file and licence file, pinned
 * by SHA-256 (decisions 6 and 61), its licence, and the square it takes. The
 * model takes three equal grey RGB planes in 0 to 1 at a fixed square, made
 * from the picture's lightness, and gives that square's colour as Lab a and
 * b planes (decision 62, `colourise.ts`). The same file runs on the server
 * and in the browser (decision 63), which gets it from this site.
 */
const tensorName = z.string().min(1)

/** Where a model runs: the server's GPU worker, or the browser on WebGPU. */
export enum ColouriseRunsOn {
  Server = 'server',
  Browser = 'browser',
}

export const colouriseModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.enum(AiToolId),
  description: z.string().min(1),
  runsOn: z.array(z.enum(ColouriseRunsOn)).min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the model and its licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  file: pinnedFileSchema,
  gpuBytes: gpuBytesSchema,
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
  /** The square the model takes, as three equal grey RGB planes in 0 to 1. */
  input: z.strictObject({
    name: tensorName,
    size: z.number().int().positive(),
  }),
  /** The square's colour, as Lab a and b planes. */
  output: z.strictObject({ name: tensorName }),
})
export type ColouriseModel = z.infer<typeof colouriseModelSchema>

export const colouriseModelManifestSchema = z.strictObject({
  models: z.array(colouriseModelSchema).min(1),
})
export type ColouriseModelManifest = z.infer<
  typeof colouriseModelManifestSchema
>

let manifest: ColouriseModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function colouriseModelManifest(): ColouriseModelManifest {
  manifest ??= colouriseModelManifestSchema.parse(manifestJson)
  return manifest
}

/** The models `tool` offers in `place`. */
export function colouriseModelsFor(
  tool: AiToolId,
  place: ColouriseRunsOn,
): ColouriseModel[] {
  const models: ColouriseModel[] = []
  for (const model of colouriseModelManifest().models)
    if (model.tool === tool && model.runsOn.includes(place)) models.push(model)
  return models
}

export function findColouriseModel(
  tool: AiToolId,
  name: string,
  place: ColouriseRunsOn,
): ColouriseModel | undefined {
  return colouriseModelsFor(tool, place).find((model) => model.name === name)
}

/** The model a tool starts with in `place`: the first it offers there. Throws for a tool with none. */
export function defaultColouriseModel(
  tool: AiToolId,
  place: ColouriseRunsOn,
): ColouriseModel {
  const [first] = colouriseModelsFor(tool, place)
  if (first === undefined)
    throw new RangeError(`The AI tool "${tool}" has no colourising model.`)
  return first
}

/** The model's file by its name, which the browser fetches; undefined for any other name. */
export function colouriseModelFile(
  model: ColouriseModel,
  name: string,
): PinnedFile | undefined {
  return model.file.name === name ? model.file : undefined
}
