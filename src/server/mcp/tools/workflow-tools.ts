import { z } from 'zod'

import { KeyAccess } from '@/features/api-keys/api-key'
import { findStep } from '@/features/pipeline/pipeline'
import {
  ImageChoice,
  ImageChoiceSchema,
  NEW_INPUT_LAYER,
} from '@/features/workflows/create-from'
import { RUN_SORTS } from '@/features/workflows/workflow-requests'
import { WORKFLOW_SORTS } from '@/features/workflows/workflow-view'

import { NotFoundError } from '../../errors.ts'
import { defineTool } from '../agent-tool.ts'
import { runFacts, workflowFacts } from '../agent-views.ts'
import { idField, pageFields, pageQuery } from './fields.ts'

const NO_SUCH_STEP = 'That step is not in the workflow.'

const workflowId = idField('The workflow, from find_workflows.')

const findWorkflows = defineTool({
  name: 'find_workflows',
  title: 'Find workflows',
  description:
    'Lists the person’s workflows by name. A workflow does the same steps to many images.',
  access: KeyAccess.Read,
  input: z.object({
    search: z
      .string()
      .default('')
      .describe('Words in the name; all when empty.'),
    sort: z.enum(WORKFLOW_SORTS).default('changed'),
    ...pageFields,
  }),
  async run({ actor, handlers }, { search, sort, ...page }) {
    const query = { q: search, sort, ...pageQuery(page) }
    const { items, next } = await handlers.workflows.find({ actor, query })
    const workflows: unknown[] = []
    for (const { id, name, updatedAt } of items) {
      workflows.push({ id, name, updatedAt })
    }
    return { data: { workflows, next } }
  },
})

const showWorkflow = defineTool({
  name: 'show_workflow',
  title: 'Show a workflow',
  description:
    'Gives a workflow’s steps, the images it runs on, what it makes, and its revision.',
  access: KeyAccess.Read,
  input: z.object({
    id: workflowId,
    stepId: idField('Only this step, in full.').optional(),
  }),
  async run({ actor, handlers }, { id, stepId }) {
    const view = await handlers.workflows.show({ actor, params: { id } })
    if (stepId === undefined) return { data: workflowFacts(view) }
    const found = findStep(view.pipeline, stepId)
    if (found === undefined) throw new NotFoundError(NO_SUCH_STEP)
    return { data: { revision: view.revision, step: found.step } }
  },
})

const createWorkflow = defineTool({
  name: 'create_workflow',
  title: 'Create a workflow',
  description:
    'Makes an empty workflow, or one with the steps of a document. Then use edit with set-inputs for its images and set-output for what it makes, and run_workflow.',
  access: KeyAccess.Full,
  input: z.object({
    name: z.string().optional(),
    documentId: idField('The document to take the steps of.').optional(),
    inputLayer: z
      .string()
      .default(NEW_INPUT_LAYER)
      .describe(
        'With documentId: the pixel layer each image takes the place of, or "new" for a layer of its own at the bottom.',
      ),
    otherImages: ImageChoiceSchema.default(ImageChoice.Keep).describe(
      'With documentId: whether its other pixel layers keep their images.',
    ),
  }),
  async run({ actor, handlers }, input) {
    const { name, documentId, inputLayer, otherImages } = input
    const named = name === undefined ? {} : { name }
    const view =
      documentId === undefined
        ? await handlers.workflows.create({ actor, body: named })
        : await handlers.copies.makeWorkflow({
            actor,
            body: { documentId, inputLayer, images: otherImages, ...named },
          })
    return { data: workflowFacts(view) }
  },
})

const runWorkflow = defineTool({
  name: 'run_workflow',
  title: 'Run a workflow',
  description:
    'Runs a workflow on its images, or on some of them, and answers with how far it is and what it made. Use check_run while it is running.',
  access: KeyAccess.Full,
  work: 'ai',
  input: z.object({
    workflowId,
    imageIds: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe('Some of the workflow’s own images; all when left out.'),
  }),
  async run({ actor, handlers, siteUrl, signal }, body) {
    const run = await handlers.work.startRun({ actor, body, signal })
    return { data: runFacts(run, siteUrl) }
  },
})

const findRuns = defineTool({
  name: 'find_runs',
  title: 'Find workflow runs',
  description: 'Lists the runs of a workflow, or of all of them.',
  access: KeyAccess.Read,
  input: z.object({
    workflowId: workflowId.optional(),
    sort: z.enum(RUN_SORTS).default('newest'),
    ...pageFields,
  }),
  async run({ actor, handlers }, { workflowId: of, sort, ...page }) {
    const query = {
      sort,
      ...pageQuery(page),
      ...(of === undefined ? {} : { workflowId: of }),
    }
    const { items, next } = await handlers.workflows.findRuns({ actor, query })
    const runs: unknown[] = []
    for (const run of items) {
      const { id, number, state, createdAt, progress } = run
      runs.push({
        id,
        number,
        workflowId: run.workflowId,
        state,
        createdAt,
        progress,
      })
    }
    return { data: { runs, next } }
  },
})

const checkRun = defineTool({
  name: 'check_run',
  title: 'Check on a run',
  description:
    'Waits up to about 25 seconds for a run to end, and says how far it is and what it made so far.',
  access: KeyAccess.Read,
  input: z.object({ runId: idField('The run’s id.') }),
  async run({ actor, handlers, siteUrl, signal }, { runId }) {
    const params = { id: runId }
    const run = await handlers.work.checkRun({ actor, params, signal })
    return { data: runFacts(run, siteUrl) }
  },
})

const cancelRun = defineTool({
  name: 'cancel_run',
  title: 'Cancel a run',
  description: 'Stops a run. The images it made so far are kept.',
  access: KeyAccess.Full,
  isRepeatable: true,
  input: z.object({ runId: idField('The run’s id.') }),
  async run({ actor, handlers, siteUrl }, { runId }) {
    const params = { id: runId }
    const run = await handlers.work.cancelRun({ actor, params })
    return { data: runFacts(run, siteUrl) }
  },
})

export const WORKFLOW_TOOLS = [
  findWorkflows,
  showWorkflow,
  createWorkflow,
  runWorkflow,
  findRuns,
  checkRun,
  cancelRun,
]
