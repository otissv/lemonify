import { z } from 'zod'

import type { HistoryPatch } from '@/features/pipeline/document-change'
import type { EditHistory } from '@/features/pipeline/edit-history'
import type { Pipeline } from '@/features/pipeline/pipeline'

export const MAX_DOCUMENT_NAME_LENGTH = 80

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
export type SourceSummary = {
  id: string
  fileName: string
  mediaType: string
  bytes: number
  width: number
  height: number
}

/** A Document as the editor works with it: its Pipeline, whether History can undo or redo, and the entries either side of the cursor so the editor can show an undo or redo at once. */
export type DocumentView = {
  id: string
  name: string
  /** The image of the first image layer that is switched on, the document's original. Null when there is none. */
  source: SourceSummary | null
  /** Every image the layers use, in pipeline order. */
  sources: ReadonlyArray<SourceSummary>
  pipeline: Pipeline
  /** Changes must name the revision they were made on, so two tabs never overwrite each other. */
  revision: number
  canUndo: boolean
  canRedo: boolean
  history: EditHistory<HistoryPatch>
  createdAt: string
  updatedAt: string
}

/** One row of the list of documents. */
export type DocumentSummary = {
  id: string
  name: string
  source: SourceSummary | null
  revision: number
  updatedAt: string
}
