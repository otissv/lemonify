import { useMemo } from 'react'

import { PreviewStatus } from '@/features/documents/document-render'
import { workflowPreviewImageUrl } from '@/features/documents/image-urls'
import {
  ServerPictureKind,
  useKeptMade,
  useServerMade,
} from '@/features/documents/server-pictures'
import { useShownInput } from '@/features/workflows/use-shown-input'
import { workflowNodeQuery } from '@/features/workflows/workflow-picture-queries'
import type { NodePicture } from '@/features/workflows/workflow-picture-queries'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'

export enum NodePreviewStatus {
  Rendering = 'rendering',
  Ready = 'ready',
  /** The node's steps cannot make a picture, such as when a pixel layer has no image. */
  None = 'none',
  Failed = 'failed',
}

export interface NodePreview {
  status: NodePreviewStatus
  /** The last picture made, kept while the next one renders. */
  picture: { url: string; width: number; height: number } | undefined
  error: string | undefined
}

/** How the picture stands, as a node's notice says it. */
export const NODE_STATUS: Readonly<Record<PreviewStatus, NodePreviewStatus>> = {
  [PreviewStatus.Rendering]: NodePreviewStatus.Rendering,
  [PreviewStatus.Ready]: NodePreviewStatus.Ready,
  [PreviewStatus.Failed]: NodePreviewStatus.Failed,
}

/**
 * The large picture of a workflow diagram node, asked for again shortly after
 * the server confirms each change, when the node or the input image the
 * filmstrip shows changes, and when a document or workflow its layers use
 * changed.
 */
export function useWorkflowNodePreview(
  workflowId: string,
  nodeId: string,
): NodePreview {
  const revision = usePipelineStore(
    (state) => workflowSession(state, workflowId)?.confirmed.revision,
  )
  const settled = usePipelineStore(
    (state) => workflowSession(state, workflowId)?.pending.length === 0,
  )
  const sourceId = useShownInput(workflowId)
  useKeptMade(workflowNodeQuery(workflowId, nodeId, sourceId), {
    enabled: settled,
    madeOf: JSON.stringify([revision, nodeId, sourceId]),
  })
  const { data, status, error } = useServerMade<NodePicture>(
    ServerPictureKind.Node,
    workflowId,
  )

  return useMemo(() => {
    const isNone = data === null && status === PreviewStatus.Ready
    return {
      status: isNone ? NodePreviewStatus.None : NODE_STATUS[status],
      picture:
        data === undefined || data === null
          ? undefined
          : {
              url: workflowPreviewImageUrl(workflowId, data.key),
              width: data.width,
              height: data.height,
            },
      error,
    }
  }, [workflowId, data, status, error])
}
