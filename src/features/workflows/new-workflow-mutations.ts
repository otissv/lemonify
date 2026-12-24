import { mutationOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { reconcilePipeline } from '@/features/pipeline/pipeline-sync'
import type { ImageSelection } from '@/features/sources/image-requests'
import { usageChanged } from '@/features/sources/images-queries'
import { workflowSummaryOf } from '@/features/workflows/workflow-view'
import type { WorkflowView } from '@/features/workflows/workflow-view'
import {
  addWorkflowImages,
  createWorkflow,
  createWorkflowFromDocument,
} from '@/features/workflows/workflows-client'
import {
  workflowLists,
  workflowQuery,
} from '@/features/workflows/workflows-queries'
import { usePipelineStore } from '@/store/pipeline-store'

/** Makes a workflow, which goes in the lists and in the editor from the server's answer, so neither asks for it. Someone waits for it, so without a network it fails at once. */
function madeBy<TAsk>(
  client: QueryClient,
  make: (ask: TAsk) => Promise<WorkflowView>,
) {
  return mutationOptions({
    networkMode: 'always',
    mutationFn: (ask: TAsk) => make(ask),
    onSuccess: (made) => {
      workflowLists.add(client, workflowSummaryOf(made))
      usePipelineStore.getState().confirmWorkflow(made, false)
    },
  })
}

export function createWorkflowOptions(client: QueryClient) {
  return madeBy(client, (ask: Parameters<typeof createWorkflow>[0]) =>
    createWorkflow(ask),
  )
}

/** Makes a workflow from a document. */
export function workflowFromDocumentOptions(client: QueryClient) {
  return madeBy(
    client,
    (ask: Parameters<typeof createWorkflowFromDocument>[0]) =>
      createWorkflowFromDocument(ask),
  )
}

type AddImages = { workflowId: string; images: ImageSelection }

/** Adds library images to a workflow's input images, on the workflow as the server has it now; answers how many it did not have already. */
export function addWorkflowImagesOptions(client: QueryClient) {
  return mutationOptions({
    networkMode: 'always',
    mutationFn: async ({ workflowId, images }: AddImages) => {
      const latest = await client.fetchQuery(workflowQuery(workflowId))
      const saved = await addWorkflowImages(latest.id, latest.revision, images)
      return { saved, added: saved.inputs.length - latest.inputs.length }
    },
    onSuccess: ({ saved, added }) => {
      if (added === 0) return
      workflowLists.put(client, workflowSummaryOf(saved))
      void reconcilePipeline(saved.id, saved)
      void usageChanged(client)
    },
  })
}
