import type { z } from 'zod'

import { appApi } from '@/features/api/app-api'
import type {
  DocumentSummary,
  DocumentView,
} from '@/features/documents/document'
import type {
  documentDetailsSchema,
  documentEditSchema,
  documentListQuerySchema,
  newDocumentSchema,
} from '@/features/documents/document-requests'
import { DOCUMENT_FILE_MEDIA_TYPE } from '@/features/documents/document-file'
import type { Page } from '@/features/lists/list-query'
import type { EmbeddedDocumentStep } from '@/features/pipeline/pipeline'
import { partOfQuery } from '@/features/pipeline/plan/plan-inputs'
import type {
  PlanInputQuery,
  PlanInputs,
} from '@/features/pipeline/plan/plan-inputs'
import type { ImageSelection } from '@/features/sources/image-requests'
import type {
  InputLayerCandidate,
  documentFromWorkflowSchema,
} from '@/features/workflows/create-from-requests'

export type DocumentListQuery = z.output<typeof documentListQuerySchema>
export type DocumentDetails = z.input<typeof documentDetailsSchema>

/** The website's calls to the documents of the API, one for each endpoint it uses. */

export function listDocuments(
  query: DocumentListQuery,
  signal?: AbortSignal,
): Promise<Page<DocumentSummary>> {
  return appApi.documents.list({ query }, { signal })
}

export function getDocument(id: string): Promise<DocumentView> {
  return appApi.documents.get({ params: { id } })
}

export function createDocument(
  body: z.input<typeof newDocumentSchema>,
): Promise<DocumentView> {
  return appApi.documents.create({ body })
}

/** Makes a document of each of the images. */
export function createDocumentsFromImages(
  images: ImageSelection,
): Promise<DocumentSummary[]> {
  return appApi.documents.fromImages({ body: { images } })
}

export function updateDocument(
  id: string,
  body: DocumentDetails,
): Promise<DocumentSummary> {
  return appApi.documents.update({ params: { id }, body })
}

export async function deleteDocument(id: string): Promise<void> {
  await appApi.documents.delete({ params: { id } })
}

export function changeDocument(
  id: string,
  body: z.input<typeof documentEditSchema>,
): Promise<DocumentView> {
  return appApi.documents.change({ params: { id }, body })
}

export function undoDocument(
  id: string,
  revision: number,
): Promise<DocumentView> {
  return appApi.documents.undo({ params: { id }, body: { revision } })
}

export function redoDocument(
  id: string,
  revision: number,
): Promise<DocumentView> {
  return appApi.documents.redo({ params: { id }, body: { revision } })
}

/** Makes a document from a document file; the browser does not know the type of one, so it is said here. */
export function importDocument(file: Blob): Promise<DocumentView> {
  const body = new Blob([file], { type: DOCUMENT_FILE_MEDIA_TYPE })
  return appApi.documents.import({ headers: {}, body })
}

export function createDocumentFromWorkflow(
  body: z.input<typeof documentFromWorkflowSchema>,
): Promise<DocumentView> {
  return appApi.documents.fromWorkflow({ body })
}

export function listInputLayers(
  id: string,
  stepId?: string,
): Promise<ReadonlyArray<InputLayerCandidate>> {
  return appApi.documents.inputLayers({
    params: { id },
    query: stepId === undefined ? {} : { stepId },
  })
}

/** What the document or workflow layer `stepId` becomes when it is embedded. */
export function embeddedDocumentLayer(
  id: string,
  stepId: string,
): Promise<EmbeddedDocumentStep> {
  return appApi.documents.embeddedLayer({ params: { id }, body: { stepId } })
}

/** Everything needed to draw a document. */
export function getDrawing(id: string): Promise<PlanInputs> {
  return appApi.drawing.document({ params: { id } })
}

/** One thing needed to draw that this tab has not seen yet. */
export function getDrawingPart(query: PlanInputQuery): Promise<PlanInputs> {
  return appApi.drawing.part({ params: partOfQuery(query) })
}
