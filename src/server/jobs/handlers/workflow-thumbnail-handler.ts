import { shownForWorkflowNode } from '@/features/workflows/workflow-thumb-plan'
import type { FilledWorkflow } from '@/features/workflows/workflow-thumb-plan'

import type { WorkflowDao, WorkflowRecord } from '../../dao/workflow-dao.ts'
import { RenderKind } from '../../tools/render-store.ts'
import { WrongJobKindError, runEach } from '../job-handler.ts'
import type { JobHandler, JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { WorkflowPlanner } from '../../render/workflow-planner.ts'
import { ensureRender } from './preview-handler.ts'
import { errorText } from './thumbnail-handler.ts'
import type {
  EnsuredRender,
  RenderHandlerDependencies,
  RenderedKind,
} from './preview-handler.ts'

export type WorkflowThumbnailHandlerDependencies = RenderHandlerDependencies & {
  workflows: WorkflowDao
  workflowPlanner: WorkflowPlanner
}

/**
 * Makes the picture of one diagram node as the given render kind: undefined
 * when the node's steps make no picture.
 */
export async function ensureWorkflowNode(
  deps: WorkflowThumbnailHandlerDependencies,
  kind: RenderedKind,
  workflow: WorkflowRecord,
  filled: FilledWorkflow,
  nodeId: string,
): Promise<EnsuredRender | undefined> {
  const shown = shownForWorkflowNode(
    filled.pipeline,
    nodeId,
    filled.inputLayerId,
  )
  if (shown === undefined) return undefined
  const plan = await deps.workflowPlanner.plan(workflow, shown)
  if (plan.skipped.length > 0) return undefined
  return ensureRender(deps, kind, plan)
}

type NodeTiles = {
  stepId: string
  key: string
  size: { width: number; height: number }
}

/**
 * Small pictures under each workflow diagram node, using the chosen input
 * image or the last added, and the full-size picture through each of
 * `tileNodeIds` as tiles, which the browser engines draw the nodes after it
 * on (decision 37 of the browser preview to-do). AI steps are never run;
 * thumbnails stop before them.
 */
export class WorkflowThumbnailHandler implements JobHandler {
  readonly #deps: WorkflowThumbnailHandlerDependencies

  constructor(deps: WorkflowThumbnailHandlerDependencies) {
    this.#deps = deps
  }

  async #tiles(
    workflow: WorkflowRecord,
    filled: FilledWorkflow,
    nodeId: string,
  ): Promise<NodeTiles | undefined> {
    try {
      const made = await ensureWorkflowNode(
        this.#deps,
        RenderKind.PreviewTiles,
        workflow,
        filled,
        nodeId,
      )
      return made === undefined ? undefined : { stepId: nodeId, ...made }
    } catch (error) {
      this.#deps.logger.warn('A workflow picture as tiles could not be made', {
        workflowId: workflow.id,
        error: errorText(error),
      })
      return undefined
    }
  }

  run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    return runEach(
      items,
      async ({ job, context }) => {
        const { payload } = job
        if (payload.kind !== JobKind.WorkflowThumbnail) {
          throw new WrongJobKindError(job)
        }
        const { workflowPlanner } = this.#deps
        const workflow = await workflowPlanner.loadForJob(
          job.ownerId,
          payload.workflowId,
          payload.revision,
        )
        const filled = await workflowPlanner.filled(workflow, payload.sourceId)
        const tileNodeIds = payload.tileNodeIds ?? []
        const total = payload.nodeIds.length + tileNodeIds.length
        const thumbnails: Array<{ stepId: string; key: string | null }> = []
        for (const [done, nodeId] of payload.nodeIds.entries()) {
          context.setProgress(done / total)
          const made = await ensureWorkflowNode(
            this.#deps,
            RenderKind.WorkflowNode,
            workflow,
            filled,
            nodeId,
          )
          thumbnails.push({ stepId: nodeId, key: made?.key ?? null })
        }
        const tiles: NodeTiles[] = []
        for (const [done, nodeId] of tileNodeIds.entries()) {
          context.setProgress((payload.nodeIds.length + done) / total)
          const made = await this.#tiles(workflow, filled, nodeId)
          if (made !== undefined) tiles.push(made)
        }
        return {
          outcome: {
            state: JobState.Done,
            result: { kind: JobKind.WorkflowThumbnail, thumbnails, tiles },
          },
        }
      },
      this.#deps.logger,
    )
  }
}
