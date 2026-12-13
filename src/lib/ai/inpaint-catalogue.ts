import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  gpuBytesSchema,
  modelLicenceSchema,
  pinnedFileSchema,
} from '../models/pinned.ts'
import type { PinnedFile } from '../models/pinned.ts'

// Imported, not read from beside this file at run time, so the production build carries it.
import manifestJson from './inpaint-models.json' with { type: 'json' }

/**
 * The catalogue of inpainting models (AI tools decision 16), read by the
 * server and the browser alike: each model's file and licence file, pinned
 * by SHA-256, its licence, and what it takes and gives. The same file runs on
 * the server and in the browser (decision 17), which gets it from this site.
 */
const tensorName = z.string().min(1)

export const inpaintModelSchema = z.strictObject({
  name: z.string().min(1),
  tool: z.enum(AiToolId),
  description: z.string().min(1),
  /** Folder below `ONNX_MODELS_ROOT` holding the model and its licence file. */
  directory: z.string().regex(/^[a-z0-9-]+$/),
  file: pinnedFileSchema,
  gpuBytes: gpuBytesSchema,
  licenceFile: pinnedFileSchema,
  licence: modelLicenceSchema,
  /** The square the crop is scaled to, as RGB planes in 0 to 1 and a mask with 1 where the area is, and the smallest crop, in the picture's pixels (decision 20). */
  input: z.strictObject({
    image: tensorName,
    mask: tensorName,
    size: z.number().int().positive(),
    minimum: z.number().int().positive(),
  }),
  /** The filled square as RGB planes, and the value its colours go up to. */
  output: z.strictObject({
    name: tensorName,
    max: z.number().positive(),
  }),
})
export type InpaintModel = z.infer<typeof inpaintModelSchema>

export const inpaintModelManifestSchema = z.strictObject({
  models: z.array(inpaintModelSchema).min(1),
})
export type InpaintModelManifest = z.infer<typeof inpaintModelManifestSchema>

let manifest: InpaintModelManifest | undefined

/** The pinned catalogue, read and validated once. */
export function inpaintModelManifest(): InpaintModelManifest {
  manifest ??= inpaintModelManifestSchema.parse(manifestJson)
  return manifest
}

export function findInpaintModel(
  tool: AiToolId,
  name: string,
): InpaintModel | undefined {
  return inpaintModelManifest().models.find(
    (model) => model.tool === tool && model.name === name,
  )
}

/** The model a tool starts with: the first it offers. Throws for a tool with no inpainting model. */
export function defaultInpaintModel(tool: AiToolId): InpaintModel {
  const found = inpaintModelManifest().models.find(
    (model) => model.tool === tool,
  )
  if (found === undefined)
    throw new RangeError(`The AI tool "${tool}" has no inpainting model.`)
  return found
}

/** The model's file by its name, which the browser fetches; undefined for any other name. */
export function inpaintModelFile(
  model: InpaintModel,
  name: string,
): PinnedFile | undefined {
  return model.file.name === name ? model.file : undefined
}
