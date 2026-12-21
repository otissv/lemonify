import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './face-restore-models.json' with { type: 'json' }

/**
 * The catalogue of face restoration models (AI tools decision 41), read by
 * the server and the browser alike: the restoring model and the face finder
 * it needs, each file and licence file pinned by SHA-256. The restoring model
 * takes one face lined up at a fixed square as RGB planes from -1 to 1 and
 * gives it back the same way; the finder takes the picture fitted into its
 * own square as BGR planes from 0 to 255 (`face-restore.ts`). The same files
 * run on the server and in the browser (decision 44), which gets them from
 * this site.
 */
const tensorName = z.string().min(1)

/** Where a model runs: the server's GPU worker, or the browser on WebGPU. */
export enum FaceRestoreRunsOn {
  Server = 'server',
  Browser = 'browser',
}

export const faceRestoreModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.literal(AiToolId.FaceRestore),
  description: z.string().min(1),
  runsOn: z.array(z.enum(FaceRestoreRunsOn)).min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding both models and their licence files. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  file: pinnedFileSchema,
  gpuBytes: gpuBytesSchema,
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
  /** The lined-up face the model takes, as RGB planes from -1 to 1. */
  input: z.strictObject({
    name: tensorName,
    size: z.number().int().positive(),
  }),
  /** The restored face, the same way. */
  output: z.strictObject({ name: tensorName }),
  /** The face finder: YuNet, whose outputs are `cls`, `obj`, `bbox` and `kps` at strides 8, 16 and 32. */
  detector: z.strictObject({
    description: z.string().min(1),
    file: pinnedFileSchema,
    licenceFile: pinnedFileSchema,
    licence: modelLicenceSchema,
    input: z.strictObject({
      name: tensorName,
      size: z.number().int().positive().multipleOf(32),
    }),
  }),
})
export type FaceRestoreModel = z.infer<typeof faceRestoreModelSchema>

export const faceRestoreModelManifestSchema = z.strictObject({
  models: z.array(faceRestoreModelSchema).min(1),
})
export type FaceRestoreModelManifest = z.infer<
  typeof faceRestoreModelManifestSchema
>

let manifest: FaceRestoreModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function faceRestoreModelManifest(): FaceRestoreModelManifest {
  manifest ??= faceRestoreModelManifestSchema.parse(manifestJson)
  return manifest
}

/** The models offered in `place`. */
export function faceRestoreModelsFor(
  place: FaceRestoreRunsOn,
): FaceRestoreModel[] {
  const models: FaceRestoreModel[] = []
  for (const model of faceRestoreModelManifest().models)
    if (model.runsOn.includes(place)) models.push(model)
  return models
}

export function findFaceRestoreModel(
  name: string,
  place: FaceRestoreRunsOn,
): FaceRestoreModel | undefined {
  return faceRestoreModelsFor(place).find((model) => model.name === name)
}

/** The model a new step starts with in `place`: the first offered there. */
export function defaultFaceRestoreModel(
  place: FaceRestoreRunsOn,
): FaceRestoreModel {
  const [first] = faceRestoreModelsFor(place)
  if (first === undefined)
    throw new RangeError('Face restoration has no model.')
  return first
}

/** Every file a model is installed with: both models and both licence files. */
export function faceRestoreModelFiles(model: FaceRestoreModel): PinnedFile[] {
  return [
    model.file,
    model.licenceFile,
    model.detector.file,
    model.detector.licenceFile,
  ]
}

/** One of the two model files by its name, which the browser fetches; undefined for any other name. */
export function faceRestoreModelFile(
  model: FaceRestoreModel,
  name: string,
): PinnedFile | undefined {
  if (model.file.name === name) return model.file
  if (model.detector.file.name === name) return model.detector.file
  return undefined
}
