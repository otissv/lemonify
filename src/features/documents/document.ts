import { z } from 'zod'

import { HistoryPatchSchema } from '@/features/pipeline/document-change'
import { editHistorySchema } from '@/features/pipeline/edit-history'
import { DocumentPipelineSchema } from '@/features/pipeline/input-layer-rules'
import { namedItemSchema } from '@/features/pipeline/named-item'

export const MAX_DOCUMENT_NAME_LENGTH = 80

/** The orders of the list of documents: the person's own, the last changed first, the newest first, and by name. */
export const DOCUMENT_SORTS = ['order', 'changed', 'newest', 'name'] as const
export type DocumentSort = (typeof DOCUMENT_SORTS)[number]

/** Where a document goes in the person's own order: beside another of their documents. */
export type DocumentPlace = { before: string } | { after: string }

/** A document's name as the server keeps it: trimmed, not empty, and no longer than the limit. The name field keeps to the same rule, so a rename shows at once as it will be saved. */
export const DocumentNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a name.')
  .max(
    MAX_DOCUMENT_NAME_LENGTH,
    `Use ${MAX_DOCUMENT_NAME_LENGTH} characters or fewer.`,
  )

/** What the browser needs to know about a Source; the file itself is fetched by id. */
export const sourceSummarySchema = z.object({
  id: z.string(),
  fileName: z.string(),
  mediaType: z.string(),
  bytes: z.number(),
  width: z.number(),
  height: z.number(),
})

export type SourceSummary = z.infer<typeof sourceSummarySchema>

/** One row of the list of documents. */
export const documentSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The image of the first pixel layer that is switched on, the document's original. Null when there is none. */
  source: sourceSummarySchema.nullable(),
  /** Changes must name the revision they were made on, so two tabs never overwrite each other. */
  revision: z.number().int(),
  /** Rises when the name or the place in the list changes, which a change to those must name. Edits do not raise it, so a rename and an edit never refuse each other. */
  detailsRevision: z.number().int(),
  updatedAt: z.string(),
})

export type DocumentSummary = z.infer<typeof documentSummarySchema>

/** A Document as the editor works with it: its row of the list, its Pipeline, whether History can undo or redo, and the entries either side of the cursor so the editor can show an undo or redo at once. */
export const documentViewSchema = documentSummarySchema.extend({
  /** Every image the layers use, in pipeline order. */
  sources: z.array(sourceSummarySchema).readonly(),
  /** The documents and workflows the layers use themselves, each once. */
  used: z.array(namedItemSchema).readonly(),
  pipeline: DocumentPipelineSchema,
  canUndo: z.boolean(),
  canRedo: z.boolean(),
  history: editHistorySchema(HistoryPatchSchema),
  createdAt: z.string(),
})

export type DocumentView = z.output<typeof documentViewSchema>

type Details = Pick<DocumentSummary, 'name' | 'detailsRevision'>

/** `next` with the name of whichever is later: a rename and an edit are saved apart, so either answer can be behind on the other's part. */
export function withLatestName<T extends Details>(next: T, held: Details): T {
  if (next.detailsRevision >= held.detailsRevision) return next
  const { name, detailsRevision } = held
  return { ...next, name, detailsRevision }
}

/** The row the list shows for a document. */
export function summaryOf({
  id,
  name,
  source,
  revision,
  detailsRevision,
  updatedAt,
}: DocumentView): DocumentSummary {
  return { id, name, source, revision, detailsRevision, updatedAt }
}
