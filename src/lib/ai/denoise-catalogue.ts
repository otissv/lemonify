import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './denoise-models.json' with { type: 'json' }

/**
 * The catalogue of denoising models (AI tools decision 35), read by the
 * server and the browser alike: each model's file and licence file, pinned
 * by SHA-256, its licence, and the square it takes. The model takes RGB in 0
 * to 1 at a fixed square and gives the denoised square the same way; larger
 * pictures go through in overlapping squares (decision 37, `denoise.ts`).
 * The same file runs on the server and in the browser (decision 38), which
 * gets it from this site.
 */
const tensorName = z.string().min(1)

/** Where a model runs: the server's GPU worker, or the browser on WebGPU. */
export enum DenoiseRunsOn {
  Server = 'server',
  Browser = 'browser',
}

export const denoiseModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.enum(AiToolId),
  description: z.string().min(1),
  runsOn: z.array(z.enum(DenoiseRunsOn)).min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the model and its licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  file: pinnedFileSchema,
  gpuBytes: gpuBytesSchema,
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
  /** The square the model takes, as RGB planes in 0 to 1. */
  input: z.strictObject({
    name: tensorName,
    tile: z.number().int().positive(),
  }),
  /** The denoised square, as RGB planes in 0 to 1. */
  output: z.strictObject({ name: tensorName }),
})
export type DenoiseModel = z.infer<typeof denoiseModelSchema>

export const denoiseModelManifestSchema = z.strictObject({
  models: z.array(denoiseModelSchema).min(1),
})
export type DenoiseModelManifest = z.infer<typeof denoiseModelManifestSchema>

let manifest: DenoiseModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function denoiseModelManifest(): DenoiseModelManifest {
  manifest ??= denoiseModelManifestSchema.parse(manifestJson)
  return manifest
}

/** The models `tool` offers in `place`. */
export function denoiseModelsFor(
  tool: AiToolId,
  place: DenoiseRunsOn,
): DenoiseModel[] {
  const models: DenoiseModel[] = []
  for (const model of denoiseModelManifest().models)
    if (model.tool === tool && model.runsOn.includes(place)) models.push(model)
  return models
}

export function findDenoiseModel(
  tool: AiToolId,
  name: string,
  place: DenoiseRunsOn,
): DenoiseModel | undefined {
  return denoiseModelsFor(tool, place).find((model) => model.name === name)
}

/** The model a tool starts with in `place`: the first it offers there. Throws for a tool with none. */
export function defaultDenoiseModel(
  tool: AiToolId,
  place: DenoiseRunsOn,
): DenoiseModel {
  const [first] = denoiseModelsFor(tool, place)
  if (first === undefined)
    throw new RangeError(`The AI tool "${tool}" has no denoising model.`)
  return first
}

/** The model's file by its name, which the browser fetches; undefined for any other name. */
export function denoiseModelFile(
  model: DenoiseModel,
  name: string,
): PinnedFile | undefined {
  return model.file.name === name ? model.file : undefined
}
