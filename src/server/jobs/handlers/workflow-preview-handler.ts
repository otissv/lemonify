import { RenderKind } from '../../tools/render-store.ts'
import { WrongJobKindError, runEach } from '../job-handler.ts'
import type { JobHandler, JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import { ensureWorkflowNode } from './workflow-thumbnail-handler.ts'
import type { WorkflowThumbnailHandlerDependencies } from './workflow-thumbnail-handler.ts'

/**
 * The large picture of one workflow diagram node, at the size a document's
 * preview is shown, or at full size as tiles when the job asks, for the
 * browser engines to draw the nodes after it on (decision 37 of the browser
 * preview to-do). It is made from the same steps as the node's thumbnail: the
 * chosen input image drawn in, and AI steps left out. A node whose steps
 * cannot make a picture has none.
 */
export class WorkflowPreviewHandler implements JobHandler {
  readonly #deps: WorkflowThumbnailHandlerDependencies

  constructor(deps: WorkflowThumbnailHandlerDependencies) {
    this.#deps = deps
  }

  run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    return runEach(
      items,
      async ({ job }) => {
        const { payload } = job
        if (payload.kind !== JobKind.WorkflowPreview) {
          throw new WrongJobKindError(job)
        }
        const { workflowPlanner } = this.#deps
        const workflow = await workflowPlanner.loadForJob(
          job.ownerId,
          payload.workflowId,
          payload.revision,
        )
        const filled = await workflowPlanner.filled(workflow, payload.sourceId)
        const picture = await ensureWorkflowNode(
          this.#deps,
          payload.tiles === true ? RenderKind.PreviewTiles : RenderKind.Preview,
          workflow,
          filled,
          payload.nodeId,
        )
        return {
          outcome: {
            state: JobState.Done,
            result: {
              kind: JobKind.WorkflowPreview,
              nodeId: payload.nodeId,
              picture:
                picture === undefined
                  ? null
                  : { key: picture.key, ...picture.size },
            },
          },
        }
      },
      this.#deps.logger,
    )
  }
}
