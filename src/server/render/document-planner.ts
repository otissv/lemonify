import { aiStandIn } from '@/features/ai/ai-stand-ins'
import type { AiStandInRule } from '@/features/ai/ai-stand-ins'
import {
  emptyPlanInputs,
  recordingLookups,
} from '@/features/pipeline/plan/plan-inputs'
import type {
  PlanInputQuery,
  PlanInputs,
  PlanReaders,
} from '@/features/pipeline/plan/plan-inputs'
import type { DocumentRecord } from '../dao/document-dao.ts'
import { StaleJobError } from '../jobs/job-handler.ts'
import type { ResultService } from '../services/result-service.ts'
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
import { layerKind } from '@/features/pipeline/layer-kinds'
import type { LayerStep } from '@/features/pipeline/layer-kinds'
import { planSteps } from '@/features/pipeline/pipeline'
import type { PlanStep } from '@/features/pipeline/pipeline'
import { canvasOfSize } from '@/features/pipeline/canvas'
import type { Canvas } from '@/features/pipeline/canvas'

const ASSUMED = 'assumed'

export type PlanOptions = {
  /** The steps to plan, as they count when the picture is made; the whole pipeline, with its groups opened, when not given. */
  steps?: ReadonlyArray<PlanStep>
  assumeAiResults?: boolean
  /** The canvas to plan on; the Document's own when not given. */
  canvas?: Canvas
  /** What stands in for an AI step with no result, so the steps after it are drawn; without it they wait. */
  standIn?: AiStandInRule
}

export type DocumentPlannerDependencies = OwnedItems & {
  results: ResultService
}

/**
 * Gets a Document ready for rendering: loads it as the Job saw it and plans
 * its Pipeline over the images of its layers. Used by every handler and
 * by the services that decide what to queue, so a plan means one thing.
 */
export class DocumentPlanner {
  readonly #deps: DocumentPlannerDependencies

  constructor(deps: DocumentPlannerDependencies) {
    this.#deps = deps
  }

  /**
   * The Document a Job was queued for. A Document that is gone, belongs to
   * someone else now, or has moved past the Job's revision makes the Job stale.
   */
  async loadForJob(
    ownerId: string,
    documentId: string,
    revision: number,
  ): Promise<DocumentRecord> {
    const document = await this.#deps.documents.findById(documentId)
    if (
      document === null ||
      document.ownerId !== ownerId ||
      document.revision !== revision
    ) {
      throw new StaleJobError()
    }
    return document
  }

  /**
   * Plans `steps` (the whole Pipeline unless a shorter list is given) on the
   * images the Pipeline opens. With `assumeAiResults`, every AI step counts as having a
   * Result, which is how the keys of all of them are learned.
   */
  async plan(
    document: DocumentRecord,
    options: PlanOptions = {},
  ): Promise<PipelinePlan> {
    const {
      steps = planSteps(document.pipeline),
      assumeAiResults = false,
      canvas = document.pipeline.canvas,
      standIn,
    } = options
    return planPipeline(
      canvas,
      steps,
      this.#lookups(document.ownerId, assumeAiResults),
      standIn === undefined ? {} : { standIn },
    )
  }

  /** The canvas of what a layer draws on its own: its image's size, or the canvas of the document or workflow it uses. Undefined when there is nothing to show. */
  async layerCanvas(
    ownerId: string,
    layer: LayerStep,
  ): Promise<Canvas | undefined> {
    const used = layerKind(layer).uses(layer)
    if (used !== undefined) {
      const sources = ownedUsedSources(ownerId, this.#deps)
      return (await usedPicture(used, sources))?.canvas
    }
    const [imageId] = layerKind(layer).sourceIds(layer)
    return imageId === undefined
      ? undefined
      : this.imageCanvas(ownerId, imageId)
  }

  /** A canvas the size of a stored image, or undefined when the image is gone or not the owner's. */
  async imageCanvas(
    ownerId: string,
    sourceId: string,
  ): Promise<Canvas | undefined> {
    const source = await this.#deps.sources.findById(sourceId)
    if (source === null || source.ownerId !== ownerId) return undefined
    return canvasOfSize(source.width, source.height)
  }

  /**
   * Everything planning `document` reads, as the User's browser is given it
   * (section 3 of the browser preview to-do): the whole pipeline is planned
   * with stand-ins, so every step, layer and AI result it reaches is read.
   */
  async inputs(document: DocumentRecord): Promise<PlanInputs> {
    const inputs = emptyPlanInputs()
    const lookups = recordingLookups(this.#readers(document.ownerId), inputs)
    await planPipeline(
      document.pipeline.canvas,
      planSteps(document.pipeline),
      lookups,
      {
        standIn: aiStandIn,
      },
    )
    return inputs
  }

  /** The owner's answer to one thing planning reads, as the browser asks for it. */
  async input(ownerId: string, query: PlanInputQuery): Promise<PlanInputs> {
    const inputs = emptyPlanInputs()
    const lookups = recordingLookups(this.#readers(ownerId), inputs)
    switch (query.kind) {
      case 'image':
        await lookups.source(query.id)
        break
      case 'document':
        await lookups.used({ kind: 'document', documentId: query.id })
        break
      case 'workflow':
        await lookups.used({ kind: 'workflow', workflowId: query.id })
        break
      case 'painting':
        await lookups.painting(query.head)
        break
      case 'ai-result':
        await lookups.aiResultPath(query.key)
        break
      case 'depth':
        await lookups.depth(query.digest)
        break
      case 'lut':
        await lookups.lut(query.id)
        break
    }
    return inputs
  }

  #readers(ownerId: string): PlanReaders {
    return {
      used: ownedUsedSources(ownerId, this.#deps),
      painting: ownedPainting(ownerId, this.#deps.documents),
      aiResultPath: (key) => this.#deps.results.findPath(ownerId, key),
      depth: ownedDepthFile(ownerId, this.#deps),
      lut: ownedLut(ownerId, this.#deps),
    }
  }

  #lookups(ownerId: string, assumeAiResults: boolean): PlanLookups {
    const readers = this.#readers(ownerId)
    return {
      aiResultPath: async (key) =>
        assumeAiResults ? ASSUMED : readers.aiResultPath(key),
      source: readers.used.image,
      used: (item) => usedPicture(item, readers.used),
      painting: readers.painting,
      depth: readers.depth,
      lut: readers.lut,
    }
  }
}
