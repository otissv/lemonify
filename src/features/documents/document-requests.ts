import { z } from 'zod'

import {
  DOCUMENT_SORTS,
  DocumentNameSchema,
} from '@/features/documents/document'
import { listQuerySchema } from '@/features/lists/list-query'
import { canvasSchema } from '@/features/pipeline/canvas'
import { DocumentChangeSchema } from '@/features/pipeline/document-change'

const id = z.string().min(1)
const revision = z.number().int().nonnegative()

/** What the list of documents takes. */
export const documentListQuerySchema = listQuerySchema(DOCUMENT_SORTS)

/** A new document from an image of the library, named after its file when no name is given. */
export const documentFromImageSchema = z.strictObject({
  sourceId: id,
  name: DocumentNameSchema.optional(),
})

/** A new document with nothing in it. */
export const blankDocumentSchema = z.strictObject({
  canvas: canvasSchema,
  name: DocumentNameSchema,
})

export const newDocumentSchema = z.union([
  documentFromImageSchema,
  blankDocumentSchema,
])

/** A new name, a new place in the person's own order, or both. */
export const documentDetailsSchema = z
  .strictObject({
    /** The `detailsRevision` the change was made on. */
    detailsRevision: revision,
    name: DocumentNameSchema.optional(),
    /** The document it goes before or after. */
    place: z
      .union([z.strictObject({ before: id }), z.strictObject({ after: id })])
      .optional(),
  })
  .refine(({ name, place }) => name !== undefined || place !== undefined, {
    message: 'Give a name, a place or both.',
  })

/** An undo or a redo, made on this revision. */
export const documentStepSchema = z.strictObject({ revision })

/** One edit of the layers, made on this revision. */
export const documentEditSchema = documentStepSchema.extend({
  change: DocumentChangeSchema,
})
