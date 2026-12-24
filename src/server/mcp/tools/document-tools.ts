import { z } from 'zod'

import { KeyAccess } from '@/features/api-keys/api-key'
import { DOCUMENT_SORTS } from '@/features/documents/document'
import { ExportFormat } from '@/features/export/export-settings'
import { ONNX_MASK_TOOLS } from '@/features/ai/onnx-mask'
import { SELECTION_MODES } from '@/features/painting/selection'
import { findStep } from '@/features/pipeline/pipeline'
import { canvasSchema } from '@/features/pipeline/canvas'

import { NotFoundError, ValidationError } from '../../errors.ts'
import { defineTool } from '../agent-tool.ts'
import { documentFacts, imageFacts, jobFacts } from '../agent-views.ts'
import { idField, pageFields, pageQuery } from './fields.ts'

const NO_SUCH_STEP = 'That step is not in the document.'
const NOT_ONE_START = 'Give imageId, canvas or workflowId: exactly one of them.'

const documentId = idField('The document, from find_documents.')

const findDocuments = defineTool({
  name: 'find_documents',
  title: 'Find documents',
  description:
    'Lists the person’s documents by name. A document is a picture made of steps: layers, edits and AI tools.',
  access: KeyAccess.Read,
  input: z.object({
    search: z
      .string()
      .default('')
      .describe('Words in the name; all when empty.'),
    sort: z.enum(DOCUMENT_SORTS).default('changed'),
    ...pageFields,
  }),
  async run({ actor, handlers }, { search, sort, ...page }) {
    const query = { q: search, sort, ...pageQuery(page) }
    const { items, next } = await handlers.documents.find({ actor, query })
    const documents: unknown[] = []
    for (const { id, name, updatedAt, source } of items) {
      const image = source === null ? null : imageFacts(source)
      documents.push({ id, name, updatedAt, image })
    }
    return { data: { documents, next } }
  },
})

const showDocument = defineTool({
  name: 'show_document',
  title: 'Show a document',
  description:
    'Gives a document’s canvas, steps in order from the bottom up, images and revision. Use look_at to see its picture.',
  access: KeyAccess.Read,
  input: z.object({
    id: documentId,
    stepId: idField('Only this step, in full.').optional(),
  }),
  async run({ actor, handlers }, { id, stepId }) {
    const view = await handlers.documents.show({ actor, params: { id } })
    if (stepId === undefined) return { data: documentFacts(view) }
    const found = findStep(view.pipeline, stepId)
    if (found === undefined) throw new NotFoundError(NO_SUCH_STEP)
    return { data: { revision: view.revision, step: found.step } }
  },
})

const createDocument = defineTool({
  name: 'create_document',
  title: 'Create a document',
  description:
    'Makes a document from a library image, empty on a canvas of a size, or from a workflow. Give exactly one of imageId, canvas and workflowId.',
  access: KeyAccess.Full,
  input: z.object({
    imageId: idField('The library image to open.').optional(),
    canvas: canvasSchema
      .optional()
      .describe('The size in pixels, and a background such as #ffffff.'),
    workflowId: idField('The workflow to make it from.').optional(),
    name: z
      .string()
      .optional()
      .describe('Its name. An empty document needs one.'),
  }),
  async run({ actor, handlers }, { imageId, canvas, workflowId, name }) {
    const starts = [imageId, canvas, workflowId]
    if (starts.filter((start) => start !== undefined).length !== 1) {
      throw new ValidationError(NOT_ONE_START)
    }
    const named = name === undefined ? {} : { name }
    const view =
      workflowId === undefined
        ? await handlers.documents.create({
            actor,
            body:
              canvas === undefined
                ? { sourceId: imageId, ...named }
                : { canvas, ...named },
          })
        : await handlers.copies.makeDocument({
            actor,
            body: { workflowId, ...named },
          })
    return { data: documentFacts(view) }
  },
})

const runAiStep = defineTool({
  name: 'run_ai_step',
  title: 'Run an AI step',
  description:
    'Runs an AI step of a document, such as upscale or denoise, or works out the depth of a portrait-focus step. Run the AI steps before it first. Answers with the job; use check_job while it is not done.',
  access: KeyAccess.Full,
  work: 'ai',
  input: z.object({
    documentId,
    stepId: idField('The step to run.'),
  }),
  async run({ actor, handlers, siteUrl, signal }, body) {
    const job = await handlers.work.runAiStep({ actor, body, signal })
    return { data: jobFacts(job, siteUrl) }
  },
})

const addAiMask = defineTool({
  name: 'add_ai_mask',
  title: 'Mask with AI',
  description:
    'Has an AI model find something in a pixel layer and adds it to a step’s mask: the subject (remove-background), the sky, people, faces, or how near things are (depth-map). To cut out a subject, name its pixel layer as the step. To edit only the sky, name the step that edits. undo takes it back.',
  access: KeyAccess.Full,
  work: 'ai',
  input: z.object({
    tool: z.enum(ONNX_MASK_TOOLS),
    documentId,
    stepId: idField('The step whose mask it is added to.'),
    fromId: idField(
      'The pixel layer to look in; the step itself when left out.',
    ).optional(),
    mode: z.enum(SELECTION_MODES).default('add'),
  }),
  async run({ actor, handlers, siteUrl, signal }, body) {
    const job = await handlers.work.addAiMask({ actor, body, signal })
    return { data: jobFacts(job, siteUrl) }
  },
})

const exportDocument = defineTool({
  name: 'export_document',
  title: 'Export a document',
  description:
    'Makes the finished image file of a document at full size. Answers with a link the person opens to download it; you cannot open the link yourself, so use look_at on the result.',
  access: KeyAccess.Full,
  work: 'queue',
  input: z.object({
    documentId,
    format: z.enum(ExportFormat).default(ExportFormat.Original),
    options: z
      .record(z.string(), z.union([z.number(), z.boolean(), z.string()]))
      .default({})
      .describe('The format’s own options, such as {"quality": 90}.'),
    width: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Resizes it to this width in pixels.'),
    keepMetadata: z.boolean().default(false),
  }),
  async run({ actor, handlers, siteUrl, signal }, body) {
    const job = await handlers.work.export({ actor, body, signal })
    return { data: jobFacts(job, siteUrl) }
  },
})

const checkJob = defineTool({
  name: 'check_job',
  title: 'Check on a job',
  description:
    'Waits up to about 25 seconds for an export or AI job to end, and says how far it is.',
  access: KeyAccess.Read,
  input: z.object({ jobId: idField('The job’s id.') }),
  async run({ actor, handlers, siteUrl, signal }, { jobId }) {
    const params = { id: jobId }
    const job = await handlers.work.checkJob({ actor, params, signal })
    return { data: jobFacts(job, siteUrl) }
  },
})

const cancelJob = defineTool({
  name: 'cancel_job',
  title: 'Cancel a job',
  description: 'Stops an export or AI job that is not done yet.',
  access: KeyAccess.Full,
  isRepeatable: true,
  input: z.object({ jobId: idField('The job’s id.') }),
  async run({ actor, handlers, siteUrl }, { jobId }) {
    const params = { id: jobId }
    const job = await handlers.work.cancelJob({ actor, params })
    return { data: jobFacts(job, siteUrl) }
  },
})

export const DOCUMENT_TOOLS = [
  findDocuments,
  showDocument,
  createDocument,
  runAiStep,
  addAiMask,
  exportDocument,
  checkJob,
  cancelJob,
]
