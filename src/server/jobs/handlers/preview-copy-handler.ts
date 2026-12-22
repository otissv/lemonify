import type { SourceDao } from '../../dao/source-dao.ts'
import { NotFoundError } from '../../errors.ts'
import type { Logger } from '../../http/logger.ts'
import type { ResultService } from '../../services/result-service.ts'
import type { ImageEngine } from '../../tools/image-engine.ts'
import { RenderKind } from '../../tools/render-store.ts'
import type { RenderStore } from '../../tools/render-store.ts'
import type { SourceStore } from '../../tools/source-store.ts'
import { StoredPyramids } from '../../tools/stored-pyramids.ts'
import { WrongJobKindError, runEach } from '../job-handler.ts'
import type { JobHandler, JobItem, JobReport } from '../job-handler.ts'
import { JobKind, JobState, PreviewCopyOf } from '../job-types.ts'
import type { PreviewCopyImage } from '../job-types.ts'

const MISSING_SOURCE = 'That image does not exist.'
const MISSING_RESULT = 'That AI result does not exist.'

export type PreviewCopyHandlerDependencies = {
  sources: SourceDao
  sourceStore: SourceStore
  results: ResultService
  renders: RenderStore
  engine: ImageEngine
  logger: Logger
}

/** The stored file a copy is made from, and the name the copy is kept under. */
type Original = { file: string; key: string }

function done(key: string): JobReport {
  return {
    outcome: {
      state: JobState.Done,
      result: { kind: JobKind.PreviewCopy, key },
    },
  }
}

/**
 * Makes the preview copy of an uploaded image or an AI result, a tile pyramid
 * at full size (decisions 4 and 27 of the browser preview to-do), and keeps it
 * in the render cache, named by the image's content hash or the result's key
 * (decision 20), with the size of the image itself. A copy that is there
 * already, with its size, is not made again.
 */
export class PreviewCopyHandler implements JobHandler {
  readonly #deps: PreviewCopyHandlerDependencies
  readonly #pyramids: StoredPyramids

  constructor(deps: PreviewCopyHandlerDependencies) {
    this.#deps = deps
    this.#pyramids = new StoredPyramids(deps.renders)
  }

  run(items: ReadonlyArray<JobItem>): Promise<ReadonlyArray<JobReport>> {
    return runEach(
      items,
      async ({ job }) => {
        const { payload } = job
        if (payload.kind !== JobKind.PreviewCopy) {
          throw new WrongJobKindError(job)
        }
        const original = await this.#original(job.ownerId, payload.image)
        if (
          (await this.#pyramids.info(RenderKind.PreviewCopy, original.key)) !==
          undefined
        ) {
          return done(original.key)
        }
        await this.#make(original)
        return done(original.key)
      },
      this.#deps.logger,
    )
  }

  async #original(ownerId: string, image: PreviewCopyImage): Promise<Original> {
    if (image.of === PreviewCopyOf.Result) {
      const file = await this.#deps.results.findPath(ownerId, image.key)
      if (file === undefined) throw new NotFoundError(MISSING_RESULT)
      return { file, key: image.key }
    }
    const source = await this.#deps.sources.findById(image.sourceId)
    if (source === null || source.ownerId !== ownerId) {
      throw new NotFoundError(MISSING_SOURCE)
    }
    return {
      file: await this.#deps.sourceStore.pathOf(source.contentHash),
      key: source.contentHash,
    }
  }

  async #make(original: Original): Promise<void> {
    const { renders, engine } = this.#deps
    const target = await renders.reserve(RenderKind.PreviewCopy, original.key)
    try {
      const output = await engine.previewCopy(original.file, target.partial)
      await renders.commit(target, {
        width: output.pictureWidth,
        height: output.pictureHeight,
      })
    } catch (error) {
      await renders.discard(target)
      throw error
    }
  }
}
