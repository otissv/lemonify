import type { ExportFormat } from '@/features/export/export-settings'
import type { JobView } from '@/features/jobs/job-view'
import type { PlanInputs } from '@/features/pipeline/plan/plan-inputs'
import type { ClearedResults } from '@/features/render/render-requests'
import type { PyramidInfo } from '@/lib/images/tile-pyramid'

import { StreamedFile } from '../http/streamed-file.ts'
import type { RenderService } from '../services/render-service.ts'
import type {
  HandlerContext,
  ItemContext,
  StepContext,
} from './handler-context.ts'

type Renders = Pick<RenderService, keyof RenderService>
type RenderContext = HandlerContext & {
  params: { id: string; kind: string; key: string }
}
type PictureContext = HandlerContext & { params: { id: string; key: string } }
type TileContext = HandlerContext & {
  params: { id: string; key: string; tile: string }
}

export class RenderHandler {
  readonly #renders: Renders

  constructor(renders: Renders) {
    this.#renders = renders
  }

  exportFormats(): Promise<ExportFormat[]> {
    return this.#renders.exportFormats()
  }

  drawing({ actor, params }: ItemContext): Promise<PlanInputs> {
    return this.#renders.planInputs(actor, params.id)
  }

  drawingPart({
    actor,
    params,
  }: HandlerContext & { params: unknown }): Promise<PlanInputs> {
    return this.#renders.drawingPart(actor, params)
  }

  preview({ actor, params, body }: ItemContext): Promise<JobView> {
    return this.#renders.requestPreview(actor, params.id, body)
  }

  pictureTiles({ actor, params, body }: ItemContext): Promise<JobView> {
    return this.#renders.requestPictureTiles(actor, params.id, body)
  }

  thumbnails({ actor, params, body }: ItemContext): Promise<JobView> {
    return this.#renders.requestThumbnails(actor, params.id, body)
  }

  runAiStep({ actor, params }: StepContext): Promise<JobView> {
    return this.#renders.requestAiStep(actor, params.id, params.stepId)
  }

  export({ actor, params, body }: ItemContext): Promise<JobView> {
    return this.#renders.requestExport(actor, params.id, body)
  }

  clearUnused({ actor, params }: ItemContext): Promise<ClearedResults> {
    return this.#renders.clearUnusedResults(actor, params.id)
  }

  async render({ actor, params }: RenderContext): Promise<StreamedFile> {
    const { id, kind, key } = params
    const opened = await this.#renders.fetch(actor, id, kind, key)
    return new StreamedFile({ ...opened, immutable: true })
  }

  picture({ actor, params }: PictureContext): Promise<PyramidInfo> {
    return this.#renders.pictureInfo(actor, params.id, params.key)
  }

  async tile({ actor, params }: TileContext): Promise<StreamedFile> {
    const { id, key, tile } = params
    const made = await this.#renders.pictureTile(actor, id, key, tile)
    return StreamedFile.ofPicture(made.data, made.mediaType)
  }

  workflowPreview({ actor, params, body }: ItemContext): Promise<JobView> {
    return this.#renders.requestWorkflowPreview(actor, params.id, body)
  }

  workflowPictureTiles({ actor, params, body }: ItemContext): Promise<JobView> {
    return this.#renders.requestWorkflowPictureTiles(actor, params.id, body)
  }

  workflowThumbnails({ actor, params, body }: ItemContext): Promise<JobView> {
    return this.#renders.requestWorkflowThumbnails(actor, params.id, body)
  }

  async workflowRender({
    actor,
    params,
  }: RenderContext): Promise<StreamedFile> {
    const { id, kind, key } = params
    const opened = await this.#renders.fetchWorkflow(actor, id, kind, key)
    return new StreamedFile({ ...opened, immutable: true })
  }

  workflowPicture({ actor, params }: PictureContext): Promise<PyramidInfo> {
    return this.#renders.workflowPictureInfo(actor, params.id, params.key)
  }

  async workflowTile({ actor, params }: TileContext): Promise<StreamedFile> {
    const { id, key, tile } = params
    const made = await this.#renders.workflowPictureTile(actor, id, key, tile)
    return StreamedFile.ofPicture(made.data, made.mediaType)
  }
}
