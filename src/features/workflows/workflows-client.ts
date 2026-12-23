import type { z } from 'zod'

import { appApi } from '@/features/api/app-api'
import type { EmbeddedDocumentStep } from '@/features/pipeline/pipeline'
import type {
  embeddedWorkflowSchema,
  workflowFromDocumentSchema,
} from '@/features/workflows/create-from-requests'
import type { WorkflowView } from '@/features/workflows/workflow-view'

/** The website's calls to the workflows of the API, one for each endpoint it uses. */

export function createWorkflowFromDocument(
  body: z.input<typeof workflowFromDocumentSchema>,
): Promise<WorkflowView> {
  return appApi.workflows.fromDocument({ body })
}

/** What the workflow, or one of its document and workflow layers, becomes when it is embedded. */
export function embeddedWorkflow(
  id: string,
  body: z.input<typeof embeddedWorkflowSchema>,
): Promise<EmbeddedDocumentStep> {
  return appApi.workflows.embeddedLayer({ params: { id }, body })
}
