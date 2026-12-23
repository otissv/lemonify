import { z } from 'zod'

import {
  describedInput,
  describedOutput,
  idParams,
} from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { fileAnswerSchema, fileBodySchema } from '@/features/api/file-body'
import {
  documentSummarySchema,
  documentViewSchema,
} from '@/features/documents/document'
import {
  documentDetailsSchema,
  documentEditSchema,
  documentListQuerySchema,
  documentStepSchema,
  newDocumentSchema,
} from '@/features/documents/document-requests'
import { pageSchema } from '@/features/lists/list-query'
import { LutExportSchema, exportedLutSchema } from '@/features/luts/lut-export'
import {
  drawingPartParams,
  PlanInputsSchema,
} from '@/features/pipeline/plan/plan-inputs'
import {
  embeddedLayerSchema,
  documentFromWorkflowSchema,
  inputLayerSchema,
  inputLayersQuerySchema,
} from '@/features/workflows/create-from-requests'
import { documentsFromImagesSchema } from '@/features/sources/image-requests'
import { EmbeddedDocumentStepSchema } from '@/features/pipeline/pipeline'

const DETAILED = { inputStructure: 'detailed' } as const
const DOCUMENTS = { ...DETAILED, tags: ['Documents'] }
const DRAWING = { ...DETAILED, tags: ['Drawing'] }
const CREATED = { successStatus: 201 } as const
const document = describedOutput(documentViewSchema)
const inputs = describedOutput(PlanInputsSchema)

export const documentsContract = {
  list: endpoint(
    {
      ...DOCUMENTS,
      method: 'GET',
      path: '/documents',
      summary: 'A page of your documents',
      description:
        'Sorted by order (your own), changed, newest or name, and searched by name and by the file name of the image.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(documentListQuerySchema) }))
    .output(pageSchema(documentSummarySchema)),
  create: endpoint(
    {
      ...DOCUMENTS,
      ...CREATED,
      method: 'POST',
      path: '/documents',
      summary: 'Makes a document from an image, or a blank one',
    },
    ['invalid_input', 'not_found'],
  )
    .input(z.object({ body: describedInput(newDocumentSchema) }))
    .output(document),
  get: endpoint(
    {
      ...DOCUMENTS,
      method: 'GET',
      path: '/documents/{id}',
      summary: 'A document, its images and its nearest undo and redo',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(document),
  update: endpoint(
    {
      ...DOCUMENTS,
      method: 'PATCH',
      path: '/documents/{id}',
      summary: 'Renames a document or puts it beside another in your order',
      description:
        'Name the detailsRevision the change was made on. It is refused with out_of_date when the name or place was changed since; edits of the layers do not count.',
    },
    ['invalid_input', 'not_found', 'out_of_date'],
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(documentDetailsSchema),
      }),
    )
    .output(documentSummarySchema),
  delete: endpoint(
    {
      ...DOCUMENTS,
      method: 'DELETE',
      path: '/documents/{id}',
      summary: 'Deletes a document, its history and its AI results',
      successStatus: 204,
    },
    ['not_found', 'document_in_use'],
  ).input(z.object({ params: idParams })),
  change: endpoint(
    {
      ...DOCUMENTS,
      method: 'POST',
      path: '/documents/{id}/changes',
      summary: 'Makes one change to the layers, as one step to undo',
      description:
        'Name the revision the change was made on. The answer is the document as it is now.',
    },
    ['invalid_input', 'not_found', 'out_of_date', 'limit_reached'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(documentEditSchema) }),
    )
    .output(document),
  undo: endpoint(
    {
      ...DOCUMENTS,
      method: 'POST',
      path: '/documents/{id}/undo',
      summary: 'Undoes the last change',
    },
    ['invalid_input', 'not_found', 'out_of_date', 'nothing_to_undo'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(documentStepSchema) }),
    )
    .output(document),
  redo: endpoint(
    {
      ...DOCUMENTS,
      method: 'POST',
      path: '/documents/{id}/redo',
      summary: 'Redoes the change that was undone last',
    },
    ['invalid_input', 'not_found', 'out_of_date', 'nothing_to_redo'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(documentStepSchema) }),
    )
    .output(document),
  file: endpoint(
    {
      ...DOCUMENTS,
      method: 'GET',
      path: '/documents/{id}/file',
      summary: 'The document, its images and its AI results as one file',
      kind: 'upload',
    },
    ['not_found', 'limit_reached'],
  )
    .input(z.object({ params: idParams }))
    .output(fileAnswerSchema),
  import: endpoint(
    {
      ...DOCUMENTS,
      ...CREATED,
      method: 'POST',
      path: '/documents/import',
      summary: 'Makes a document from a document file',
      description: 'Send the file as the body, as application/zip.',
      kind: 'upload',
    },
    ['invalid_input', 'limit_reached'],
  )
    .input(
      z.object({
        headers: z.looseObject({ 'content-length': z.string().optional() }),
        body: fileBodySchema,
      }),
    )
    .output(document),
  fromImages: endpoint(
    {
      ...DOCUMENTS,
      ...CREATED,
      method: 'POST',
      path: '/documents/from-images',
      summary: 'Makes a document of each of several images',
      description:
        'Name the images in ids, or send all for every image q finds, or the whole library without q, but for those in except. At most 100 at once, and none when one of them is missing.',
    },
    ['invalid_input', 'not_found', 'selection_changed'],
  )
    .input(z.object({ body: describedInput(documentsFromImagesSchema) }))
    .output(z.array(documentSummarySchema)),
  fromWorkflow: endpoint(
    {
      ...DOCUMENTS,
      ...CREATED,
      method: 'POST',
      path: '/documents/from-workflow',
      summary: 'Makes a document from a workflow or one of its layers',
    },
    ['invalid_input', 'not_found'],
  )
    .input(z.object({ body: describedInput(documentFromWorkflowSchema) }))
    .output(document),
  inputLayers: endpoint(
    {
      ...DOCUMENTS,
      method: 'GET',
      path: '/documents/{id}/input-layers',
      summary: 'The layers that can take each image of a workflow made from it',
    },
    ['invalid_input', 'not_found'],
  )
    .input(
      z.object({
        params: idParams,
        query: describedInput(inputLayersQuerySchema),
      }),
    )
    .output(z.array(inputLayerSchema)),
  embeddedLayer: endpoint(
    {
      ...DOCUMENTS,
      method: 'POST',
      path: '/documents/{id}/embedded-layers',
      isRead: true,
      summary: 'What a document or workflow layer becomes when it is embedded',
      description:
        'Nothing is changed. Put it in the layer’s place with a convert-step change.',
    },
    ['invalid_input', 'not_found'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(embeddedLayerSchema) }),
    )
    .output(describedOutput(EmbeddedDocumentStepSchema)),
  exportLut: endpoint(
    {
      ...DOCUMENTS,
      ...CREATED,
      method: 'POST',
      path: '/documents/{id}/lut-exports',
      summary: 'Makes a LUT of a document’s colour steps',
      description:
        'The LUT is kept in your library under the document’s name; read it as a file at /luts/{id}/file. Steps a LUT cannot hold, such as blur and masked steps, are left out and listed with the reason. For a Hald PNG, the nearest square grid is used.',
      kind: 'queue',
    },
    ['invalid_input', 'not_found'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(LutExportSchema) }),
    )
    .output(exportedLutSchema),
}

export const drawingContract = {
  document: endpoint(
    {
      ...DRAWING,
      method: 'GET',
      path: '/documents/{id}/drawing',
      summary: 'Everything needed to draw a document',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(inputs),
  part: endpoint(
    {
      ...DRAWING,
      method: 'GET',
      path: '/drawing/{kind}/{id}',
      summary: 'One thing needed to draw, such as a painting’s strokes',
      description:
        'What does not exist, or is not yours, is answered with null or false.',
    },
    ['invalid_input'],
  )
    .input(z.object({ params: describedInput(drawingPartParams) }))
    .output(inputs),
}
