import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './segment-models.json' with { type: 'json' }

/**
 * The catalogue of promptable segmentation models (AI tools decision 12),
 * read by the server and the browser alike. Such a model is two ONNX graphs:
 * an image encoder, run once per picture, and a prompt decoder, run once per
 * click (decision 13). Each graph keeps its weights in a file of their own
 * beside it, named in the graph, so both files are pinned by SHA-256 and kept
 * in one folder with the licence file. The same model runs on the server and
 * in the browser, which gets its files from this site.
 */
const unit = z.number().min(0).max(1)
const tensorName = z.string().min(1)

const graphSchema = z.strictObject({
  graph: pinnedFileSchema,
  /** The graph's external weights, which ONNX Runtime reads from beside it by this name. */
  weights: pinnedFileSchema,
})

export const segmentModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.enum(AiToolId),
  description: z.string().min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the graphs, their weights and the licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  gpuBytes: gpuBytesSchema,
  encoder: graphSchema.extend({
    input: tensorName,
    /** The embeddings the encoder gives, which the decoder takes by the same names. */
    outputs: z.array(tensorName).min(1),
  }),
  decoder: graphSchema.extend({
    points: tensorName,
    labels: tensorName,
    boxes: tensorName,
    masks: tensorName,
    scores: tensorName,
  }),
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
  /** The square the picture is scaled into, and how its RGB is normalised. */
  input: z.strictObject({
    size: z.number().int().positive(),
    mean: z.tuple([unit, unit, unit]),
    std: z.tuple([
      z.number().positive(),
      z.number().positive(),
      z.number().positive(),
    ]),
  }),
})
export type SegmentModel = z.infer<typeof segmentModelSchema>

export const segmentModelManifestSchema = z.strictObject({
  models: z.array(segmentModelSchema).min(1),
})
export type SegmentModelManifest = z.infer<typeof segmentModelManifestSchema>

let manifest: SegmentModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function segmentModelManifest(): SegmentModelManifest {
  manifest ??= segmentModelManifestSchema.parse(manifestJson)
  return manifest
}

export function findSegmentModel(
  tool: AiToolId,
  name: string,
): SegmentModel | undefined {
  return segmentModelManifest().models.find(
    (model) => model.tool === tool && model.name === name,
  )
}

/** The model a tool starts with: the first it offers. Throws for a tool with no segmentation model. */
export function defaultSegmentModel(tool: AiToolId): SegmentModel {
  const found = segmentModelManifest().models.find(
    (model) => model.tool === tool,
  )
  if (found === undefined)
    throw new RangeError(`The AI tool "${tool}" has no segmentation model.`)
  return found
}

/** The graphs and weights of a model, which the browser fetches. */
export function segmentModelFiles(model: SegmentModel): PinnedFile[] {
  return [
    model.encoder.graph,
    model.encoder.weights,
    model.decoder.graph,
    model.decoder.weights,
  ]
}

/** One of the model's graphs or weights by its name, or undefined for any other name. */
export function segmentModelFile(
  model: SegmentModel,
  name: string,
): PinnedFile | undefined {
  return segmentModelFiles(model).find((file) => file.name === name)
}
