import { StaleJobError } from '../jobs/job-handler.ts'
import type { WorkflowRecord } from '../dao/workflow-dao.ts'
import { planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import {
  ownedDepthFile,
  ownedLut,
  ownedPainting,
  ownedUsedSources,
} from './used-pictures.ts'
import { usedPicture } from '@/features/pipeline/plan/used-picture'
import type { OwnedItems } from './used-pictures.ts'
import type { PipelinePlan } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanStep } from '@/features/pipeline/pipeline'
import type { Canvas } from '@/features/pipeline/canvas'
import {
  filledWorkflow,
  shownInputIdOf,
} from '@/features/workflows/workflow-thumb-plan'
import type { FilledWorkflow } from '@/features/workflows/workflow-thumb-plan'

export type WorkflowPlanOptions = {
  steps: ReadonlyArray<PlanStep>
  canvas: Canvas
}

export type WorkflowPlannerDependencies = OwnedItems

/** Loads a workflow for rendering and plans its pipeline for thumbnails. */
export class WorkflowPlanner {
  readonly #deps: WorkflowPlannerDependencies

  constructor(deps: WorkflowPlannerDependencies) {
    this.#deps = deps
  }

  async loadForJob(
    ownerId: string,
    workflowId: string,
    revision: number,
  ): Promise<WorkflowRecord> {
    const workflow = await this.#deps.workflows.findById(workflowId)
    if (
      workflow === null ||
      workflow.ownerId !== ownerId ||
      workflow.revision !== revision
    ) {
      throw new StaleJobError()
    }
    return workflow
  }

  async plan(
    workflow: WorkflowRecord,
    shown: WorkflowPlanOptions,
  ): Promise<PipelinePlan> {
    return planPipeline(
      shown.canvas,
      shown.steps,
      this.#lookups(workflow.ownerId),
    )
  }

  /** The pipeline with `sourceId` (else the workflow's last input image) drawn in, on the canvas a run would give it, which is what its diagram pictures show. Left as it is, its input layer drawing nothing, when it has no input image that can be found. */
  async filled(
    workflow: WorkflowRecord,
    sourceId?: string,
  ): Promise<FilledWorkflow> {
    const { definition } = workflow
    const shownSourceId = shownInputIdOf(definition, sourceId)
    if (shownSourceId === undefined)
      return filledWorkflow(definition, undefined)
    const image = await this.sourceSize(workflow.ownerId, shownSourceId)
    return filledWorkflow(
      definition,
      image === undefined ? undefined : { id: shownSourceId, ...image },
    )
  }

  async sourceSize(
    ownerId: string,
    sourceId: string,
  ): Promise<{ width: number; height: number } | undefined> {
    const source = await this.#deps.sources.findById(sourceId)
    if (source === null || source.ownerId !== ownerId) return undefined
    return { width: source.width, height: source.height }
  }

  #lookups(ownerId: string): PlanLookups {
    const used = ownedUsedSources(ownerId, this.#deps)
    return {
      aiResultPath: async () => undefined,
      source: used.image,
      used: (item) => usedPicture(item, used),
      painting: ownedPainting(ownerId, this.#deps.documents),
      depth: ownedDepthFile(ownerId, this.#deps),
      lut: ownedLut(ownerId, this.#deps),
    }
  }
}
