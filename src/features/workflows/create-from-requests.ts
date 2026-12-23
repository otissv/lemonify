import { z } from 'zod'

import { DocumentNameSchema } from '@/features/documents/document'
import { pictureSizeSchema } from '@/features/pipeline/canvas'
import {
  ImageChoiceSchema,
  InputLayerChoiceSchema,
} from '@/features/workflows/create-from'
import { WorkflowNameSchema } from '@/features/workflows/workflow'

const id = z.string().min(1)

/** A layer that can become a new workflow's input layer, by the name it is shown by. */
export const inputLayerSchema = z.object({ id: z.string(), name: z.string() })
export type InputLayerCandidate = z.infer<typeof inputLayerSchema>

export const inputLayersQuerySchema = z.object({
  /** A group, embedded document layer or document layer to start from. */
  stepId: id.optional(),
})

export const workflowFromDocumentSchema = z.strictObject({
  documentId: id,
  /** A group, embedded document layer or document layer to start from; the whole document when left out. */
  stepId: id.optional(),
  /** The pixel layer each input image goes in, or `new` for an empty one. */
  inputLayer: InputLayerChoiceSchema,
  /** What becomes of the other pixel layers' images. */
  images: ImageChoiceSchema,
  /** The document's name, made unique, when left out. */
  name: WorkflowNameSchema.optional(),
})

export const documentFromWorkflowSchema = z.strictObject({
  workflowId: id,
  /** A group, embedded document layer or workflow layer to start from; the whole workflow when left out. */
  stepId: id.optional(),
  /** The image for the input layer, or null for none; the last input image when left out. */
  inputImage: id.nullable().optional(),
  /** Only for a workflow that takes each image's size and has no image. */
  size: pictureSizeSchema.optional(),
  /** The workflow's name, made unique, when left out. */
  name: DocumentNameSchema.optional(),
})

/** The document or workflow layer to embed. */
export const embeddedLayerSchema = z.strictObject({ stepId: id })

/** One of a workflow's layers to embed, or the workflow itself with an image in its input layer. */
export const embeddedWorkflowSchema = z.union([
  embeddedLayerSchema,
  z.strictObject({ sourceId: id.optional() }),
])
