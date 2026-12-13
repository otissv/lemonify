import { z } from 'zod'

import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './deblur-models.json' with { type: 'json' }

/**
 * The catalogue of deblurring models (AI tools decisions 65 and 67), read by
 * the server and the browser alike: one model for each kind of blur, its
 * file and licence file pinned by SHA-256, its licence, and the square it
 * takes. The model takes RGB in 0 to 1 at a fixed square and gives the
 * sharpened square the same way; larger pictures go through in overlapping
 * squares (decision 68, `image-tiles.ts`). The same files run on the server
 * and in the browser (decision 69), which gets them from this site.
 */
const tensorName = z.string().min(1)

/** Where a model runs: the server's GPU worker, or the browser on WebGPU. */
export enum DeblurRunsOn {
  Server = 'server',
  Browser = 'browser',
}

export const deblurModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.literal(AiToolId.Deblur),
  /** The kind of blur the model takes away (decision 66). */
  blur: z.enum(DeblurBlur),
  description: z.string().min(1),
  runsOn: z.array(z.enum(DeblurRunsOn)).min(1),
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
  /** The sharpened square, as RGB planes in 0 to 1. */
  output: z.strictObject({ name: tensorName }),
})
export type DeblurModel = z.infer<typeof deblurModelSchema>

export const deblurModelManifestSchema = z
  .strictObject({ models: z.array(deblurModelSchema).min(1) })
  .refine(
    ({ models }) =>
      Object.values(DeblurBlur).every((blur) =>
        models.some((model) => model.blur === blur),
      ),
    'Every kind of blur needs a model.',
  )
export type DeblurModelManifest = z.infer<typeof deblurModelManifestSchema>

let manifest: DeblurModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function deblurModelManifest(): DeblurModelManifest {
  manifest ??= deblurModelManifestSchema.parse(manifestJson)
  return manifest
}

/** The models that run in `place`. */
export function deblurModelsFor(place: DeblurRunsOn): DeblurModel[] {
  const models: DeblurModel[] = []
  for (const model of deblurModelManifest().models)
    if (model.runsOn.includes(place)) models.push(model)
  return models
}

/** The model that takes away `blur` in `place`: the first the catalogue lists for it there. Throws when there is none. */
export function deblurModelFor(
  blur: DeblurBlur,
  place: DeblurRunsOn,
): DeblurModel {
  const model = deblurModelsFor(place).find(
    (candidate) => candidate.blur === blur,
  )
  if (model === undefined)
    throw new RangeError(`No deblurring model takes away ${blur} blur here.`)
  return model
}

/** The model's file by its name, which the browser fetches; undefined for any other name. */
export function deblurModelFile(
  model: DeblurModel,
  name: string,
): PinnedFile | undefined {
  return model.file.name === name ? model.file : undefined
}
