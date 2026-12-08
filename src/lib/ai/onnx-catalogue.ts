import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import { modelLicenceSchema, pinnedFileSchema } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './onnx-models.json' with { type: 'json' }

/**
 * The catalogue of models the ONNX tools run (AI tools decision 6), read by
 * the server and the browser alike: each model's file and licence file,
 * pinned by SHA-256, its licence, and what it takes and gives. The server
 * downloads a model the first time its tool is used (`onnx-models.ts`); the
 * browser downloads the same file the first time the tool runs there
 * (decision 7).
 */
const unit = z.number().min(0).max(1)
const channels = z.tuple([unit, unit, unit])

export const onnxModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.enum(AiToolId),
  description: z.string().min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the model and its licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  file: pinnedFileSchema,
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
  /** The picture the model takes: RGB, resized to this size, scaled to 0-1 and normalised per channel, laid out NCHW. */
  input: z.strictObject({
    name: z.string().min(1),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    mean: channels,
    std: z.tuple([
      z.number().positive(),
      z.number().positive(),
      z.number().positive(),
    ]),
  }),
  /** Nodes run on the CPU when the model runs on WebGPU, because each needs more storage buffers in one shader than WebGPU allows (16); the process test checks the list against the model. */
  cpuNodes: z.array(z.string().min(1)),
  /** The one-channel matte the model gives, at the input's size, and what turns its values into 0-1. */
  output: z.strictObject({
    name: z.string().min(1),
    activation: z.enum(['sigmoid', 'none']),
  }),
})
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

/** The models a tool offers, in catalogue order. */
export function onnxModelsFor(tool: AiToolId): OnnxModel[] {
  const models: OnnxModel[] = []
  for (const model of onnxModelManifest().models)
    if (model.tool === tool) models.push(model)
  return models
}

export function findOnnxModel(
  tool: AiToolId,
  name: string,
): OnnxModel | undefined {
  return onnxModelManifest().models.find(
    (model) => model.tool === tool && model.name === name,
  )
}

/** The model a tool starts with: the first it offers. Throws for a tool with no ONNX model. */
export function defaultOnnxModel(tool: AiToolId): OnnxModel {
  const [first] = onnxModelsFor(tool)
  if (first === undefined)
    throw new RangeError(`The AI tool "${tool}" has no ONNX model.`)
  return first
}
