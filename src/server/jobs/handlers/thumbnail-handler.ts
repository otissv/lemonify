import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { stepsThrough } from '@/features/pipeline/step-input'
import { thumbnailPictures } from '@/features/pipeline/step-thumbnails'
import type {
  ThumbnailPicture,
  ThumbnailShown,
} from '@/features/pipeline/step-thumbnails'
import type { PictureSize } from '@/features/pipeline/canvas'

import type { DocumentRecord } from '../../dao/document-dao.ts'
import { RenderKind } from '../../tools/render-store.ts'
import { WrongJobKindError, runEach } from '../job-handler.ts'
import type { JobHandler, JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState } from '../job-types.ts'
import type { JobPayload } from '../job-types.ts'
import { ensureRender } from './preview-handler.ts'
import type { RenderHandlerDependencies } from './preview-handler.ts'

/** One small picture, and the size in its own pixels of what it shows; a key of null has no picture and no size. */
type Thumbnail = {
  stepId: string
  key: string | null
  before?: true
  size?: PictureSize
}

/** A picture through a step kept as tiles, for the browser engines to draw on. */
type Tiles = { stepId: string; key: string; size: PictureSize }

type ThumbnailPayload = Extract<JobPayload, { kind: JobKind.Thumbnail }>

type Made = Pick<Thumbnail, 'key' | 'size'>

const NOT_MADE: Made = { key: null }

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Renders a small picture of the Document after each of the asked-for steps,
 * and of its own image for a layer, and before each of the asked-for steps,
 * each as `thumbnailPictures` says, and keeps the picture through each of
 * `tileStepIds` at full size as tiles, which the browser engines draw the
 * small pictures after a step they cannot draw on (decision 36 of the
 * browser preview to-do). A step that is switched off or not set up has no
 * picture (its key is null). An AI step with no Result yet is drawn by its
 * stand-in, so the steps after it have pictures too (decision 6).
 */
export class ThumbnailHandler implements JobHandler {
  readonly #deps: RenderHandlerDependencies

  constructor(deps: RenderHandlerDependencies) {
    this.#deps = deps
  }

  /** A small picture and its true size, or none when its steps cannot make one, so one picture that fails does not take the others with it. */
  async #thumbnail(
    document: DocumentRecord,
    picture: ThumbnailPicture,
  ): Promise<Made> {
    try {
      const plan = await this.#deps.planner.plan(document, {
        canvas: picture.canvas,
        steps: picture.steps,
        standIn: aiStandIn,
      })
      if (plan.skipped.length > 0) return NOT_MADE
      return await ensureRender(this.#deps, RenderKind.Thumbnail, plan)
    } catch (error) {
      this.#deps.logger.warn('A small picture could not be made', {
        documentId: document.id,
        error: errorText(error),
      })
      return NOT_MADE
    }
  }

  /** The picture through a step at full size as tiles, as a preview of it as tiles is made, or undefined when it cannot be made. */
  async #tiles(
    document: DocumentRecord,
    stepId: string,
  ): Promise<Tiles | undefined> {
    const steps = stepsThrough(document.pipeline, stepId)
    if (steps === undefined) return undefined
    try {
      const plan = await this.#deps.planner.plan(document, {
        steps,
        standIn: aiStandIn,
      })
      const made = await ensureRender(this.#deps, RenderKind.PreviewTiles, plan)
      return { stepId, ...made }
    } catch (error) {
      this.#deps.logger.warn('A picture as tiles could not be made', {
        documentId: document.id,
        error: errorText(error),
      })
      return undefined
    }
  }

  async #shown(
    document: DocumentRecord,
    payload: ThumbnailPayload,
  ): Promise<ThumbnailShown[]> {
    const { planner } = this.#deps
    return thumbnailPictures(
      document.pipeline,
      { stepIds: payload.stepIds, beforeStepIds: payload.beforeStepIds ?? [] },
      (layer) => planner.layerCanvas(document.ownerId, layer),
    )
  }

  run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    return runEach(
      items,
      async ({ job, context }) => {
        const { payload } = job
        if (payload.kind !== JobKind.Thumbnail) throw new WrongJobKindError(job)
        const document = await this.#deps.planner.loadForJob(
          job.ownerId,
          payload.documentId,
          payload.revision,
        )
        const shown = await this.#shown(document, payload)
        const tileStepIds = payload.tileStepIds ?? []
        const total = shown.length + tileStepIds.length
        const thumbnails: Thumbnail[] = []
        for (const [done, { stepId, before, picture }] of shown.entries()) {
          context.setProgress(done / total)
          const made =
            picture === undefined
              ? NOT_MADE
              : await this.#thumbnail(document, picture)
          thumbnails.push({
            stepId,
            ...made,
            ...(before === undefined ? {} : { before }),
          })
        }
        const tiles: Tiles[] = []
        for (const [done, stepId] of tileStepIds.entries()) {
          context.setProgress((shown.length + done) / total)
          const made = await this.#tiles(document, stepId)
          if (made !== undefined) tiles.push(made)
        }
        return {
          outcome: {
            state: JobState.Done,
            result: { kind: JobKind.Thumbnail, thumbnails, tiles },
          },
        }
      },
      this.#deps.logger,
    )
  }
}
