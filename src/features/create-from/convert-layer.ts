import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { embeddedDocumentLayer } from '@/features/documents/documents-client'
import { embeddedWorkflow } from '@/features/workflows/workflows-client'
import { errorMessage } from '@/lib/error-message'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

const CONVERT_FAILED = 'The layer could not be converted.'

/**
 * Turns the document layer or workflow layer `stepId` of the open document or
 * workflow `itemId` into an embedded document layer holding a copy of what it
 * uses, as one edit that undo takes back. The server makes the copy; a refusal
 * is told to the person.
 */
export async function convertLayer(
  itemId: string,
  stepId: string,
): Promise<void> {
  const isWorkflow =
    workflowSession(usePipelineStore.getState(), itemId) !== undefined
  try {
    const step = isWorkflow
      ? await embeddedWorkflow(itemId, { stepId })
      : await embeddedDocumentLayer(itemId, stepId)
    await applyEdit(itemId, { type: 'convert-step', step })
  } catch (error) {
    useUiStore.getState().setLiveNotice(errorMessage(error, CONVERT_FAILED))
  }
}
