import { z } from 'zod'

import {
  describedInput,
  describedOutput,
  idParams,
} from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { fileAnswerSchema } from '@/features/api/file-body'
import { pageSchema } from '@/features/lists/list-query'
import { EmbeddedDocumentStepSchema } from '@/features/pipeline/pipeline'
import {
  embeddedWorkflowSchema,
  workflowFromDocumentSchema,
} from '@/features/workflows/create-from-requests'
import {
  addImagesSchema,
  newRunSchema,
} from '@/features/sources/image-requests'
import {
  freeNameQuerySchema,
  newWorkflowSchema,
  runListQuerySchema,
  workflowDetailsSchema,
  workflowEditSchema,
  workflowListQuerySchema,
  workflowStepSchema,
} from '@/features/workflows/workflow-requests'
import { runViewSchema } from '@/features/workflows/workflow-run'
import {
  workflowSummarySchema,
  workflowViewSchema,
} from '@/features/workflows/workflow-view'

const WORKFLOWS = { inputStructure: 'detailed', tags: ['Workflows'] } as const
const RUNS = { inputStructure: 'detailed', tags: ['Runs'] } as const
const CREATED = { successStatus: 201 } as const
const workflow = describedOutput(workflowViewSchema)

export const workflowsContract = {
  list: endpoint(
    {
      ...WORKFLOWS,
      method: 'GET',
      path: '/workflows',
      summary: 'A page of your workflows',
      description: 'Sorted by changed, newest or name, and searched by name.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(workflowListQuerySchema) }))
    .output(pageSchema(workflowSummarySchema)),
  suggestName: endpoint(
    {
      ...WORKFLOWS,
      method: 'GET',
      path: '/workflows/free-name',
      summary: 'A name none of your workflows has',
      description:
        'The name given as like, with a number after it when it is taken, or Workflow and a number.',
    },
    ['invalid_input'],
  )
    .input(z.object({ query: describedInput(freeNameQuerySchema) }))
    .output(z.object({ name: z.string() })),
  create: endpoint(
    {
      ...WORKFLOWS,
      ...CREATED,
      method: 'POST',
      path: '/workflows',
      summary: 'Makes an empty workflow',
    },
    ['invalid_input', 'name_in_use'],
  )
    .input(z.object({ body: describedInput(newWorkflowSchema) }))
    .output(workflow),
  get: endpoint(
    {
      ...WORKFLOWS,
      method: 'GET',
      path: '/workflows/{id}',
      summary: 'A workflow and its nearest undo and redo',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(workflow),
  update: endpoint(
    {
      ...WORKFLOWS,
      method: 'PATCH',
      path: '/workflows/{id}',
      summary: 'Renames a workflow',
      description:
        'Name the detailsRevision the change was made on. It is refused with out_of_date when the name was changed since; edits do not count.',
    },
    ['invalid_input', 'not_found', 'out_of_date', 'name_in_use'],
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(workflowDetailsSchema),
      }),
    )
    .output(workflowSummarySchema),
  delete: endpoint(
    {
      ...WORKFLOWS,
      method: 'DELETE',
      path: '/workflows/{id}',
      summary: 'Deletes a workflow and its history; its runs stay',
      successStatus: 204,
    },
    ['not_found', 'workflow_in_use'],
  ).input(z.object({ params: idParams })),
  change: endpoint(
    {
      ...WORKFLOWS,
      method: 'POST',
      path: '/workflows/{id}/changes',
      summary: 'Makes one change, as one step to undo',
      description:
        'Name the revision the change was made on. The answer is the workflow as it is now.',
    },
    ['invalid_input', 'not_found', 'out_of_date'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(workflowEditSchema) }),
    )
    .output(workflow),
  undo: endpoint(
    {
      ...WORKFLOWS,
      method: 'POST',
      path: '/workflows/{id}/undo',
      summary: 'Undoes the last change',
    },
    ['invalid_input', 'not_found', 'out_of_date', 'nothing_to_undo'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(workflowStepSchema) }),
    )
    .output(workflow),
  redo: endpoint(
    {
      ...WORKFLOWS,
      method: 'POST',
      path: '/workflows/{id}/redo',
      summary: 'Redoes the change that was undone last',
    },
    ['invalid_input', 'not_found', 'out_of_date', 'nothing_to_redo'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(workflowStepSchema) }),
    )
    .output(workflow),
  addImages: endpoint(
    {
      ...WORKFLOWS,
      method: 'POST',
      path: '/workflows/{id}/images',
      summary: 'Adds images of your library to its input images',
      description:
        'Name the images in ids, or send all for every image q finds, or the whole library without q, but for those in except. It is one step to undo.',
    },
    ['invalid_input', 'not_found', 'out_of_date', 'selection_changed'],
  )
    .input(
      z.object({ params: idParams, body: describedInput(addImagesSchema) }),
    )
    .output(workflow),
  run: endpoint(
    {
      ...WORKFLOWS,
      ...CREATED,
      method: 'POST',
      path: '/workflows/{id}/runs',
      summary: 'Runs a workflow on its input images, or some of them',
      description:
        'The answer is the run as it starts. Read it again to see how far it is.',
      kind: 'ai',
    },
    ['invalid_input', 'not_found', 'limit_reached', 'selection_changed'],
  )
    .input(z.object({ params: idParams, body: describedInput(newRunSchema) }))
    .output(runViewSchema),
  fromDocument: endpoint(
    {
      ...WORKFLOWS,
      method: 'POST',
      path: '/workflows/from-document',
      summary: 'Makes a workflow from a document or one of its layers',
      successStatus: 201,
    },
    ['invalid_input', 'not_found', 'name_in_use'],
  )
    .input(z.object({ body: describedInput(workflowFromDocumentSchema) }))
    .output(describedOutput(workflowViewSchema)),
  embeddedLayer: endpoint(
    {
      ...WORKFLOWS,
      method: 'POST',
      path: '/workflows/{id}/embedded-layers',
      isRead: true,
      summary: 'What a workflow, or one of its layers, becomes when embedded',
      description:
        'Nothing is changed. Add the workflow to a document with an add-step change, or put the layer in place with a convert-step change.',
    },
    ['invalid_input', 'not_found'],
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(embeddedWorkflowSchema),
      }),
    )
    .output(describedOutput(EmbeddedDocumentStepSchema)),
}

export const runsContract = {
  list: endpoint(
    {
      ...RUNS,
      method: 'GET',
      path: '/runs',
      summary: 'A page of your workflow runs',
      description:
        'Of one workflow, or of all. Sorted by newest or oldest, and searched by the name of the workflow.',
    },
    ['invalid_input', 'invalid_cursor'],
  )
    .input(z.object({ query: describedInput(runListQuerySchema) }))
    .output(pageSchema(runViewSchema)),
  get: endpoint(
    {
      ...RUNS,
      method: 'GET',
      path: '/runs/{id}',
      summary: 'A run, and where each of its images has got to',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(runViewSchema),
  cancel: endpoint(
    {
      ...RUNS,
      method: 'POST',
      path: '/runs/{id}/cancel',
      summary: 'Stops a run; the images it has finished stay',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(runViewSchema),
  delete: endpoint(
    {
      ...RUNS,
      method: 'DELETE',
      path: '/runs/{id}',
      summary: 'Deletes a run that has ended, and the images it made',
      successStatus: 204,
    },
    ['not_found', 'run_in_progress'],
  ).input(z.object({ params: idParams })),
  file: endpoint(
    {
      ...RUNS,
      method: 'GET',
      path: '/runs/{id}/file',
      summary: 'Every finished image of a run, in one zip file',
      kind: 'upload',
    },
    ['invalid_input', 'not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(fileAnswerSchema),
}
