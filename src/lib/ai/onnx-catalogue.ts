import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './onnx-models.json' with { type: 'json' }

/**
 * The catalogue of models the ONNX tools run (AI tools decision 6), read by
 * the server and the browser alike: each model's file and licence file,
 * pinned by SHA-256, its licence, and what it takes and gives. The server
 * downloads a model the first time its tool is used (`onnx-models.ts`). Each
 * model runs in one place: Remove background runs BiRefNet lite on the
 * server and ISNet general-use in the browser, since BiRefNet's deformable
 * attention has no WebGPU kernels in the browser (decision 11). The browser
 * gets its model from this site, which serves the server's checked copy.
 */
/** Where a model runs: the server's GPU worker, or the browser on WebGPU (AI tools decision 11). */
export enum OnnxRunsOn {
  Server = 'server',
  Browser = 'browser',
}

const unit = z.number().min(0).max(1)
const channels = z.tuple([unit, unit, unit])

const baseModelShape = {
  name: z.string().min(1),
  tool: z.enum(AiToolId),
  description: z.string().min(1),
  /** Where the model runs; one that runs in both places is the same file in each (AI tools decision 22). */
  runsOn: z.array(z.enum(OnnxRunsOn)).min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the model and its licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  file: pinnedFileSchema,
  gpuBytes: gpuBytesSchema,
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
}

/** A model that gives one plane for the whole picture: a matte, or a depth. */
export const matteModelSchema = z.strictObject({
  kind: z.literal('matte'),
  ...baseModelShape,
  /** The picture the model takes: RGB, resized to its size (`modelSize`), scaled to 0-1 and normalised per channel, laid out NCHW. */
  input: z.strictObject({
    name: z.string().min(1),
    size: z.discriminatedUnion('fit', [
      z.strictObject({
        fit: z.literal('stretch'),
        width: z.number().int().positive(),
        height: z.number().int().positive(),
      }),
      z.strictObject({
        fit: z.literal('long-side'),
        longSide: z.number().int().positive(),
        multiple: z.number().int().positive(),
      }),
    ]),
    mean: channels,
    std: z.tuple([
      z.number().positive(),
      z.number().positive(),
      z.number().positive(),
    ]),
  }),
  /** The one plane the model gives, at the input's size, and what turns its values into 0-1: a matte, or relative depth with the nearest highest. */
  output: z.strictObject({
    name: z.string().min(1),
    activation: z.enum(['sigmoid', 'none', 'normalise']),
  }),
})
export type MatteModel = z.infer<typeof matteModelSchema>

/** YuNet, which finds faces; its square input is BGR from 0 to 255, fitted without stretching, and it gives scores, boxes and landmarks on three grids (`src/lib/ai/face-restore.ts`). The faces become a plane in `src/lib/ai/face-selection.ts` (AI tools decisions 50 to 53). */
export const faceModelSchema = z.strictObject({
  kind: z.literal('faces'),
  ...baseModelShape,
  input: z.strictObject({
    name: z.string().min(1),
    size: z.number().int().positive(),
  }),
})
export type FaceModel = z.infer<typeof faceModelSchema>

export const onnxModelSchema = z.discriminatedUnion('kind', [
  matteModelSchema,
  faceModelSchema,
])
export type OnnxModel = z.infer<typeof onnxModelSchema>

export const onnxModelManifestSchema = z.strictObject({
  models: z.array(onnxModelSchema).min(1),
})
export type OnnxModelManifest = z.infer<typeof onnxModelManifestSchema>

let manifest: OnnxModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function onnxModelManifest(): OnnxModelManifest {
  manifest ??= onnxModelManifestSchema.parse(manifestJson)
  return manifest
}

/** The models a tool offers where it runs, in catalogue order. */
export function onnxModelsFor(tool: AiToolId, runsOn: OnnxRunsOn): OnnxModel[] {
  const models: OnnxModel[] = []
  for (const model of onnxModelManifest().models)
    if (model.tool === tool && model.runsOn.includes(runsOn)) models.push(model)
  return models
}

export function findOnnxModel(
  tool: AiToolId,
  name: string,
  runsOn: OnnxRunsOn,
): OnnxModel | undefined {
  return onnxModelManifest().models.find(
    (model) =>
      model.tool === tool &&
      model.name === name &&
      model.runsOn.includes(runsOn),
  )
}

/** The model a tool starts with where it runs: the first it offers there. Throws for a tool with no ONNX model there. */
export function defaultOnnxModel(
  tool: AiToolId,
  runsOn: OnnxRunsOn,
): OnnxModel {
  const [first] = onnxModelsFor(tool, runsOn)
  if (first === undefined)
    throw new RangeError(
      `The AI tool "${tool}" has no ONNX model for the ${runsOn}.`,
    )
  return first
}
