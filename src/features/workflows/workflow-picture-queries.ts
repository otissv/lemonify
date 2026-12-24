import { queryOptions } from '@tanstack/react-query'

import {
  PREVIEW_DELAY_MS,
  THUMBNAIL_DELAY_MS,
} from '@/features/documents/document-picture-queries'
import type {
  ServerThumbnailAsk,
  ServerThumbnails,
} from '@/features/documents/document-render'
import {
  PICTURE_FAILED,
  ServerPictureKind,
  madeByJob,
  serverPictureKey,
  settled,
} from '@/features/documents/server-pictures'
import {
  requestWorkflowPreview,
  requestWorkflowThumbnails,
} from '@/features/render/renders-client'
import { JobKind } from '@/server/jobs/job-types'

/** The large picture of a diagram node, or null when the node's steps make none, such as when a pixel layer has no image. */
export type NodePicture = { key: string; width: number; height: number } | null

/** What the server is asked for: the nodes `ask` names while a browser engine draws the rest, with the pictures as tiles it draws them on, or else every node. */
function thumbnailRequest(
  workflowId: string,
  sourceId: string | undefined,
  ask: ServerThumbnailAsk | undefined,
): Parameters<typeof requestWorkflowThumbnails>[0] {
  return {
    workflowId,
    ...(sourceId === undefined ? {} : { sourceId }),
    ...(ask === undefined
      ? {}
      : { nodeIds: [...ask.stepIds], tileNodeIds: [...ask.tileStepIds] }),
  }
}

/**
 * The small pictures the server makes for the nodes of a workflow's diagram,
 * with `sourceId` (else the last input image added) in the input layer: those
 * `ask` names while a browser engine draws the diagram, with the pictures as
 * tiles the engine draws the rest on (decision 37 of the browser preview
 * to-do), or else every node's. A node without one is left empty.
 */
export function workflowThumbnailsQuery(
  workflowId: string,
  sourceId: string | undefined,
  ask: ServerThumbnailAsk | undefined,
) {
  return queryOptions({
    queryKey: serverPictureKey(ServerPictureKind.Thumbnails, workflowId),
    queryFn: async ({ signal }): Promise<ServerThumbnails> => {
      await settled(THUMBNAIL_DELAY_MS, signal)
      const result = await madeByJob(
        () =>
          requestWorkflowThumbnails(
            thumbnailRequest(workflowId, sourceId, ask),
          ),
        signal,
      )
      if (result?.kind !== JobKind.WorkflowThumbnail) {
        throw new Error(PICTURE_FAILED)
      }
      return { thumbnails: result.thumbnails, tiles: result.tiles }
    },
  })
}

/** The large picture the server makes of one node of a workflow's diagram. */
export function workflowNodeQuery(
  workflowId: string,
  nodeId: string,
  sourceId: string | undefined,
) {
  return queryOptions({
    queryKey: serverPictureKey(ServerPictureKind.Node, workflowId),
    queryFn: async ({ signal }): Promise<NodePicture> => {
      await settled(PREVIEW_DELAY_MS, signal)
      const result = await madeByJob(
        () =>
          requestWorkflowPreview(
            sourceId === undefined
              ? { workflowId, nodeId }
              : { workflowId, nodeId, sourceId },
          ),
        signal,
      )
      if (result?.kind !== JobKind.WorkflowPreview) {
        throw new Error(PICTURE_FAILED)
      }
      return result.picture
    },
  })
}
