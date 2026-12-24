import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo } from 'react'

import { bitmapUrl } from '@/features/documents/bitmap-url'
import { THUMBNAIL_DELAY_MS } from '@/features/documents/document-picture-queries'
import { workflowPictureUrl } from '@/features/documents/image-urls'
import type { PictureAddress } from '@/features/documents/image-urls'
import { planLookups } from '@/features/documents/plan-lookups'
import type { BitmapUrl } from '@/features/documents/thumbnail-drawing'
import { useInputsVersion } from '@/features/documents/use-browser-plan'
import {
  drawThumbnailsFor,
  useOpenThumbnails,
  useStartTiles,
} from '@/features/documents/use-engine-thumbnails'
import type { ThumbnailTarget } from '@/features/documents/use-engine-thumbnails'
import { shownWorkflow } from '@/features/pipeline/pipeline-session'
import { useShownInput } from '@/features/workflows/use-shown-input'
import {
  everyNodeFromServer,
  filledForBrowser,
  planWorkflowNodes,
} from '@/features/workflows/workflow-engine-pictures'
import { workflowPreviewNodeIds } from '@/features/workflows/workflow-graph-layout'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'

/**
 * Keeps the small pictures of an open workflow's diagram nodes drawn by the
 * browser engine while one draws (decision 37 of the browser preview to-do):
 * the workflow as shown, edits not yet saved included, with the input image
 * the filmstrip shows drawn in, is planned shortly after each change and
 * every node the engine can draw is drawn, inside 96 px. A node after a
 * step with no browser version is drawn on the server's picture through it,
 * kept as tiles; the picture of such a step stays the server's. While the
 * page is open the workflow is marked as one the engine draws the small
 * pictures of, and when it closes the pictures drawn for it are freed.
 */
export function useWorkflowEngineThumbnails(
  workflowId: string,
  drawing: boolean,
  toUrl: BitmapUrl = bitmapUrl,
): void {
  const session = usePipelineStore((state) =>
    workflowSession(state, workflowId),
  )
  const sourceId = useShownInput(workflowId)
  const client = useQueryClient()
  const version = useInputsVersion()
  const tiles = useStartTiles(workflowId)
  const definition = useMemo(
    () => (session === undefined ? undefined : shownWorkflow(session)),
    [session],
  )
  const pictureUrl = useCallback<PictureAddress>(
    (key) => workflowPictureUrl(workflowId, key),
    [workflowId],
  )
  useOpenThumbnails(workflowId)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version means what the pictures are planned from changed
  useEffect(() => {
    if (!drawing || definition === undefined) return
    const nodeIds = workflowPreviewNodeIds({
      id: workflowId,
      name: '',
      ...definition,
    })
    const lookups = planLookups(client, workflowId)
    const target: ThumbnailTarget = {
      id: workflowId,
      pictureUrl,
      plan: async () =>
        planWorkflowNodes(
          await filledForBrowser(definition, sourceId, lookups),
          nodeIds,
          lookups,
        ),
      allFromServer: () => everyNodeFromServer(nodeIds),
    }
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void drawThumbnailsFor(target, tiles, toUrl, controller.signal)
    }, THUMBNAIL_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    client,
    workflowId,
    drawing,
    definition,
    sourceId,
    pictureUrl,
    tiles,
    toUrl,
    version,
  ])
}
