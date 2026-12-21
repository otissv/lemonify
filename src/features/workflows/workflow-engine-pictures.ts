import type { EngineThumbnails } from '@/features/documents/document-render'
import { ThumbnailFrom } from '@/features/documents/document-render'
import type { PlannedThumbnail } from '@/features/documents/engine-thumbnails'
import {
  BrowserStartKind,
  browserPlan,
} from '@/features/pipeline/plan/browser-plan'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type { BrowserVersions } from '@/features/pipeline/plan/browser-versions'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import {
  filledWorkflow,
  shownForWorkflowNode,
  shownInputIdOf,
} from '@/features/workflows/workflow-thumb-plan'
import type { FilledWorkflow } from '@/features/workflows/workflow-thumb-plan'

/** The workflow as its diagram pictures show it, with the input image's size read from what the browser plans with, as the server's planner reads it. */
export async function filledForBrowser(
  definition: WorkflowDefinition,
  sourceId: string | undefined,
  lookups: PlanLookups,
): Promise<FilledWorkflow> {
  const shownSourceId = shownInputIdOf(definition, sourceId)
  if (shownSourceId === undefined) return filledWorkflow(definition, undefined)
  const source = await lookups.source(shownSourceId)
  return filledWorkflow(
    definition,
    source === undefined
      ? undefined
      : { id: shownSourceId, width: source.width, height: source.height },
  )
}

/**
 * The engine's plan of one diagram node's picture (decision 37 of the browser
 * preview to-do): the node's steps as the server's workflow pictures take
 * them, AI steps left out. Undefined when the node's steps make no picture.
 */
export async function planWorkflowNode(
  filled: FilledWorkflow,
  nodeId: string,
  lookups: PlanLookups,
  versions: BrowserVersions = BROWSER_VERSIONS,
): Promise<BrowserRenderPlan | undefined> {
  const shown = shownForWorkflowNode(
    filled.pipeline,
    nodeId,
    filled.inputLayerId,
  )
  if (shown === undefined) return undefined
  const plan = await browserPlan(shown, lookups, versions)
  return plan.skipped.length > 0 ? undefined : plan
}

/**
 * Plans the small picture of each diagram node in the browser (decision 37):
 * the engine draws every node it can, from the blank canvas or from the
 * server's picture through the last step it has no version of, kept as
 * tiles; the picture of such a step itself stays the server's.
 */
export async function planWorkflowNodes(
  filled: FilledWorkflow,
  nodeIds: ReadonlyArray<string>,
  lookups: PlanLookups,
  versions: BrowserVersions = BROWSER_VERSIONS,
): Promise<PlannedThumbnail[]> {
  const planned: PlannedThumbnail[] = []
  for (const stepId of nodeIds) {
    const plan = await planWorkflowNode(filled, stepId, lookups, versions)
    if (plan === undefined) {
      planned.push({ stepId, from: ThumbnailFrom.None })
      continue
    }
    const { start } = plan
    const serverOnly =
      start.kind === BrowserStartKind.Server && start.throughStepId === stepId
    planned.push(
      serverOnly
        ? { stepId, from: ThumbnailFrom.Server }
        : { stepId, from: ThumbnailFrom.Engine, plan },
    )
  }
  return planned
}

/** Every node's small picture left to the server, for a workflow the browser could not plan, as with no engine. */
export function everyNodeFromServer(
  nodeIds: ReadonlyArray<string>,
): EngineThumbnails {
  return {
    ask: { stepIds: [...nodeIds], beforeStepIds: [], tileStepIds: [] },
    thumbnails: nodeIds.map((stepId) => ({
      stepId,
      from: ThumbnailFrom.Server,
    })),
  }
}
