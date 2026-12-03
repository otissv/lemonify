import type { ServerThumbnailAsk } from '@/features/documents/document-render'
import { waitForJob } from '@/features/jobs/follow-job'
import {
  requestWorkflowPreview,
  requestWorkflowThumbnails,
} from '@/features/render/render-functions'
import { errorMessage } from '@/lib/error-message'
import { JobKind, JobState } from '@/server/jobs/job-types'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'

const PREVIEW_FAILED = 'The picture could not be made.'

/** What became of asking for a node's large picture: the render and its size, none when the node's steps cannot make one, or why it failed. */
export type NodePreviewOutcome =
  | { kind: 'picture'; key: string; width: number; height: number }
  | { kind: 'none' }
  | { kind: 'failed'; error: string }

/** What the server is asked for: the nodes `ask` names while a browser engine draws the rest, with the pictures as tiles it draws them on, or else every node. */
function thumbnailRequest(
  workflowId: string,
  sourceId: string | undefined,
  ask: ServerThumbnailAsk | undefined,
): Parameters<typeof requestWorkflowThumbnails>[0]['data'] {
  return {
    workflowId,
    ...(sourceId === undefined ? {} : { sourceId }),
    ...(ask === undefined
      ? {}
      : { nodeIds: [...ask.stepIds], tileNodeIds: [...ask.tileStepIds] }),
  }
}

/**
 * Asks for small pictures under workflow nodes, with `sourceId` (else the
 * last input image added) in the input layer: those `ask` names while a
 * browser engine draws the diagram, with the pictures as tiles the engine
 * draws the rest on (decision 37 of the browser preview to-do), or else
 * every node's. A node without one is left empty.
 */
export async function refreshWorkflowThumbnails(
  workflowId: string,
  sourceId: string | undefined,
  ask: ServerThumbnailAsk | undefined,
  signal: AbortSignal,
): Promise<void> {
  try {
    const queued = await requestWorkflowThumbnails({
      data: thumbnailRequest(workflowId, sourceId, ask),
    })
    const ended = await waitForJob(queued.id, signal)
    const result = ended?.result
    if (
      ended?.state !== JobState.Done ||
      result?.kind !== JobKind.WorkflowThumbnail
    ) {
      return
    }
    usePipelineStore.getState().setThumbnails(workflowId, result.thumbnails)
    if (ask !== undefined) {
      useBrowserPictureStore
        .getState()
        .setThumbnailTiles(workflowId, result.tiles)
    }
  } catch {
    if (signal.aborted) return
  }
}

/** Asks for the large picture of one workflow diagram node and waits for it. Undefined when `signal` aborted first. */
export async function loadWorkflowNodePreview(
  workflowId: string,
  nodeId: string,
  sourceId: string | undefined,
  signal: AbortSignal,
): Promise<NodePreviewOutcome | undefined> {
  try {
    const queued = await requestWorkflowPreview({
      data:
        sourceId === undefined
          ? { workflowId, nodeId }
          : { workflowId, nodeId, sourceId },
    })
    const ended = await waitForJob(queued.id, signal)
    if (ended === undefined) return undefined
    const result = ended.result
    if (
      ended.state !== JobState.Done ||
      result?.kind !== JobKind.WorkflowPreview
    ) {
      return { kind: 'failed', error: ended.error ?? PREVIEW_FAILED }
    }
    return result.picture === null
      ? { kind: 'none' }
      : { kind: 'picture', ...result.picture }
  } catch (error) {
    if (signal.aborted) return undefined
    return { kind: 'failed', error: errorMessage(error, PREVIEW_FAILED) }
  }
}
