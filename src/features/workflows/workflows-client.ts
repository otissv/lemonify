import type { z } from 'zod'

import { appApi } from '@/features/api/app-api'
import type { Page } from '@/features/lists/list-query'
import type { EmbeddedDocumentStep } from '@/features/pipeline/pipeline'
import type {
  embeddedWorkflowSchema,
  workflowFromDocumentSchema,
} from '@/features/workflows/create-from-requests'
import type {
  newWorkflowSchema,
  runListQuerySchema,
  workflowDetailsSchema,
  workflowEditSchema,
  workflowListQuerySchema,
} from '@/features/workflows/workflow-requests'
import type { ImageSelection } from '@/features/sources/image-requests'
import { MAX_WORKFLOW_NAME_LENGTH } from '@/features/workflows/workflow'
import type { RunView } from '@/features/workflows/workflow-run'
import type {
  WorkflowSummary,
  WorkflowView,
} from '@/features/workflows/workflow-view'

export type WorkflowListQuery = z.output<typeof workflowListQuerySchema>
export type RunListQuery = z.output<typeof runListQuerySchema>

/** The website's calls to the workflows of the API, one for each endpoint it uses. */

export function listWorkflows(
  query: WorkflowListQuery,
  signal?: AbortSignal,
): Promise<Page<WorkflowSummary>> {
  return appApi.workflows.list({ query }, { signal })
}

export function getWorkflow(id: string): Promise<WorkflowView> {
  return appApi.workflows.get({ params: { id } })
}

/** A name no workflow has, like the one given, or `Workflow` and a number. */
export async function freeWorkflowName(like?: string): Promise<string> {
  const query =
    like === undefined ? {} : { like: like.slice(0, MAX_WORKFLOW_NAME_LENGTH) }
  return (await appApi.workflows.suggestName({ query })).name
}

export function createWorkflow(
  body: z.input<typeof newWorkflowSchema>,
): Promise<WorkflowView> {
  return appApi.workflows.create({ body })
}

export function updateWorkflow(
  id: string,
  body: z.input<typeof workflowDetailsSchema>,
): Promise<WorkflowSummary> {
  return appApi.workflows.update({ params: { id }, body })
}

export async function deleteWorkflow(id: string): Promise<void> {
  await appApi.workflows.delete({ params: { id } })
}

export function changeWorkflow(
  id: string,
  body: z.input<typeof workflowEditSchema>,
): Promise<WorkflowView> {
  return appApi.workflows.change({ params: { id }, body })
}

export function undoWorkflow(
  id: string,
  revision: number,
): Promise<WorkflowView> {
  return appApi.workflows.undo({ params: { id }, body: { revision } })
}

export function redoWorkflow(
  id: string,
  revision: number,
): Promise<WorkflowView> {
  return appApi.workflows.redo({ params: { id }, body: { revision } })
}

/** Adds images to the input images, on this revision. */
export function addWorkflowImages(
  id: string,
  revision: number,
  images: ImageSelection,
): Promise<WorkflowView> {
  return appApi.workflows.addImages({
    params: { id },
    body: { revision, images },
  })
}

/** Starts a run on the chosen input images, or on all of them. */
export function runWorkflow(
  id: string,
  images?: ImageSelection,
): Promise<RunView> {
  const body = images === undefined ? {} : { images }
  return appApi.workflows.run({ params: { id }, body })
}

export function listRuns(
  query: RunListQuery,
  signal?: AbortSignal,
): Promise<Page<RunView>> {
  return appApi.runs.list({ query }, { signal })
}

export function getRun(id: string): Promise<RunView> {
  return appApi.runs.get({ params: { id } })
}

export function cancelRun(id: string): Promise<RunView> {
  return appApi.runs.cancel({ params: { id } })
}

export async function deleteRun(id: string): Promise<void> {
  await appApi.runs.delete({ params: { id } })
}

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
