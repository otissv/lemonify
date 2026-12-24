import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { planLookups } from '@/features/documents/plan-lookups'
import { PreviewStatus } from '@/features/documents/document-render'
import type {
  BrowserPlanned,
  ShownFrame,
} from '@/features/documents/document-render'
import { workflowPictureUrl } from '@/features/documents/image-urls'
import type { PictureAddress } from '@/features/documents/image-urls'
import {
  useServerTiles,
  workflowTilesQuery,
} from '@/features/documents/tile-queries'
import { useInputsVersion } from '@/features/documents/use-browser-plan'
import {
  useEngineDrawing,
  useServerPictureLoading,
} from '@/features/documents/use-engine-preview'
import type { TilesQueryFor } from '@/features/documents/use-engine-preview'
import { useScreenView } from '@/features/documents/use-screen-view'
import { shownWorkflow } from '@/features/pipeline/pipeline-session'
import { errorMessage } from '@/lib/error-message'
import { useShownInput } from '@/features/workflows/use-shown-input'
import {
  filledForBrowser,
  planWorkflowNode,
} from '@/features/workflows/workflow-engine-pictures'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'

const PLAN_FAILED = 'The picture could not be planned.'

/** What the engine shows for a workflow diagram node: whether the node has a picture at all, and the frame drawn of it. */
export interface EngineNodePreview {
  /** The node's steps make no picture, such as when a pixel layer has no image. */
  none: boolean
  status: PreviewStatus
  /** How the page lays out the frame drawn of it. */
  shown: ShownFrame | undefined
  error: string | undefined
}

/** The browser's plan of one node, as the engine drawing takes it; undefined for a node with no picture. */
type NodePlanned =
  | { nodeId: string; planned: BrowserPlanned | undefined }
  | undefined

function plannedOf(
  plan: Awaited<ReturnType<typeof planWorkflowNode>>,
): BrowserPlanned | undefined {
  if (plan === undefined) return undefined
  return {
    plan,
    view: undefined,
    pendingStepIds: [],
    waitingLayerIds: [],
    outOfDateDepthIds: [],
    problems: [],
  }
}

function failedPlan(error: unknown): BrowserPlanned {
  return {
    view: undefined,
    pendingStepIds: [],
    waitingLayerIds: [],
    outOfDateDepthIds: [],
    problems: [],
    error: errorMessage(error, PLAN_FAILED),
  }
}

/** Plans the node's picture in the browser, as the workflow is shown with its edits not yet saved and the input image the filmstrip shows, again whenever any of those change. */
function useNodePlanned(
  workflowId: string,
  nodeId: string,
  drawing: boolean,
): NodePlanned {
  const session = usePipelineStore((state) =>
    workflowSession(state, workflowId),
  )
  const sourceId = useShownInput(workflowId)
  const client = useQueryClient()
  const version = useInputsVersion()
  const definition = useMemo(
    () => (session === undefined ? undefined : shownWorkflow(session)),
    [session],
  )
  const [planned, setPlanned] = useState<NodePlanned>()

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version means what the plan was made from changed
  useEffect(() => {
    if (!drawing || definition === undefined) return
    let current = true
    useBrowserPictureStore
      .getState()
      .setEngineStatus(workflowId, PreviewStatus.Rendering)
    const lookups = planLookups(client, workflowId)
    filledForBrowser(definition, sourceId, lookups)
      .then((filled) => planWorkflowNode(filled, nodeId, lookups))
      .then(
        (plan) => {
          if (current) setPlanned({ nodeId, planned: plannedOf(plan) })
        },
        (error: unknown) => {
          if (current) setPlanned({ nodeId, planned: failedPlan(error) })
        },
      )
    return () => {
      current = false
    }
  }, [client, workflowId, nodeId, drawing, definition, sourceId, version])

  return planned?.nodeId === nodeId ? planned : undefined
}

/**
 * The large picture of a workflow diagram node drawn by the browser engine
 * while one draws (decision 37 of the browser preview to-do), as the
 * document canvas is: the engine draws the node's steps the moment they
 * change, the part on screen as sharp as the view shows it, and the server
 * is asked only for the picture through the last step the browser cannot
 * draw, at full size as tiles, once the workflow is saved.
 */
export function useWorkflowEnginePreview(
  workflowId: string,
  nodeId: string,
  drawing: boolean,
): EngineNodePreview {
  const node = useNodePlanned(workflowId, nodeId, drawing)
  const planned = node?.planned
  const sourceId = useShownInput(workflowId)
  const settled = usePipelineStore((state) => {
    const session = workflowSession(state, workflowId)
    return session !== undefined && session.pending.length === 0
  })
  const server = useServerTiles(workflowId)
  const preview = useBrowserPictureStore(
    (state) => state.enginePreviews[workflowId],
  )
  const screen = useScreenView(workflowId)
  const queryFor = useCallback<TilesQueryFor>(
    (throughStepId) => workflowTilesQuery(workflowId, throughStepId, sourceId),
    [workflowId, sourceId],
  )
  const pictureUrl = useCallback<PictureAddress>(
    (key) => workflowPictureUrl(workflowId, key),
    [workflowId],
  )
  useServerPictureLoading(drawing, settled, planned, queryFor)
  useEngineDrawing(workflowId, drawing, planned, server, screen, pictureUrl)

  const none = node !== undefined && planned === undefined
  return {
    none,
    status: preview?.status ?? PreviewStatus.Rendering,
    shown: none ? undefined : preview?.shown,
    error: preview?.error,
  }
}
