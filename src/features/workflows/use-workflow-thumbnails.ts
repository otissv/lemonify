import { useCallback, useEffect, useMemo } from 'react'

import { workflowThumbnailImageUrl } from '@/features/documents/image-urls'
import type { PictureAddress } from '@/features/documents/image-urls'
import {
  asksNothing,
  shownThumbnails,
  useEngineThumbnailsShown,
  useServerAsk,
} from '@/features/pipeline/use-step-thumbnails'
import type { ShownThumbnail } from '@/features/pipeline/use-step-thumbnails'
import { useShownInput } from '@/features/workflows/use-shown-input'
import { refreshWorkflowThumbnails } from '@/features/workflows/workflow-render-sync'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'

export const WORKFLOW_THUMBNAIL_DELAY_MS = 300

/**
 * Keeps the server's workflow diagram thumbnails up to date while `active`,
 * drawing the input image the filmstrip shows. While a browser engine draws
 * the diagram of the open workflow, only what it leaves to the server is
 * asked for (decision 37 of the browser preview to-do), and nothing when it
 * draws every node.
 */
export function useWorkflowThumbnails(
  workflowId: string,
  active: boolean,
): void {
  const revision = usePipelineStore(
    (state) => workflowSession(state, workflowId)?.confirmed.revision,
  )
  const pictureVersion = usePipelineStore(
    (state) => state.pictureVersions[workflowId],
  )
  const pending = usePipelineStore(
    (state) => workflowSession(state, workflowId)?.pending.length ?? 0,
  )
  const sourceId = useShownInput(workflowId)
  const { ask, waiting } = useServerAsk(workflowId)
  const askKey = ask === undefined ? undefined : JSON.stringify(ask)

  // biome-ignore lint/correctness/useExhaustiveDependencies: revision, pending, a change to what layers use and a change to what the engine leaves to the server retrigger the ask
  useEffect(() => {
    if (!active || revision === undefined || waiting || asksNothing(ask)) {
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const session = workflowSession(usePipelineStore.getState(), workflowId)
      if (session === undefined || session.pending.length > 0) return
      void refreshWorkflowThumbnails(
        workflowId,
        sourceId,
        ask,
        controller.signal,
      )
    }, WORKFLOW_THUMBNAIL_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    workflowId,
    active,
    revision,
    pending,
    pictureVersion,
    sourceId,
    waiting,
    askKey,
  ])
}

/** The small picture of each node of a workflow diagram, as the diagram and the sidebar show them: the engine's while one draws the open workflow, else the server's. */
export function useShownWorkflowThumbnails(
  workflowId: string,
): ShownThumbnail[] {
  const server = usePipelineStore((state) => state.thumbnails[workflowId])
  const engine = useEngineThumbnailsShown(workflowId)
  const thumbnailUrl = useCallback<PictureAddress>(
    (key) => workflowThumbnailImageUrl(workflowId, key),
    [workflowId],
  )
  return useMemo(
    () => shownThumbnails(thumbnailUrl, server, engine),
    [thumbnailUrl, server, engine],
  )
}
