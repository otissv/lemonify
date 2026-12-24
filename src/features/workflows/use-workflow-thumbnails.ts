import { useCallback, useMemo } from 'react'

import { workflowThumbnailImageUrl } from '@/features/documents/image-urls'
import type { PictureAddress } from '@/features/documents/image-urls'
import { useKeptMade } from '@/features/documents/server-pictures'
import {
  asksNothing,
  shownThumbnails,
  useEngineThumbnailsShown,
  useServerAsk,
  useServerThumbnails,
} from '@/features/pipeline/use-step-thumbnails'
import type { ShownThumbnail } from '@/features/pipeline/use-step-thumbnails'
import { useShownInput } from '@/features/workflows/use-shown-input'
import { workflowThumbnailsQuery } from '@/features/workflows/workflow-picture-queries'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'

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
  const settled = usePipelineStore(
    (state) => workflowSession(state, workflowId)?.pending.length === 0,
  )
  const sourceId = useShownInput(workflowId)
  const { ask, waiting } = useServerAsk(workflowId)

  useKeptMade(workflowThumbnailsQuery(workflowId, sourceId, ask), {
    enabled: active && settled && !waiting && !asksNothing(ask),
    madeOf: JSON.stringify([revision, sourceId, ask]),
  })
}

/** The small picture of each node of a workflow diagram, as the diagram and the sidebar show them: the engine's while one draws the open workflow, else the server's. */
export function useShownWorkflowThumbnails(
  workflowId: string,
): ShownThumbnail[] {
  const server = useServerThumbnails(workflowId)?.thumbnails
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
