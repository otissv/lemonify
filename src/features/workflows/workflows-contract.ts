import { z } from 'zod'

import {
  describedInput,
  describedOutput,
  idParams,
} from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { EmbeddedDocumentStepSchema } from '@/features/pipeline/pipeline'
import {
  embeddedWorkflowSchema,
  workflowFromDocumentSchema,
} from '@/features/workflows/create-from-requests'
import { workflowViewSchema } from '@/features/workflows/workflow-view'

const WORKFLOWS = { inputStructure: 'detailed', tags: ['Workflows'] } as const

export const workflowsContract = {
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
