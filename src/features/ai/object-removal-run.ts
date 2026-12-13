import { AiToolId } from '@/features/ai/ai-tools'
import { browserInpaint } from '@/features/ai/browser-inpaint'
import {
  base64Of,
  bytesOf,
  decodedPixels,
  encodedPicture,
} from '@/features/ai/browser-pictures'
import { NOTHING_TO_REMOVE, rasterArea } from '@/features/ai/object-area'
import type { ObjectArea } from '@/features/ai/object-area'
import {
  addObjectRemovalFill,
  objectRemovalLayerPicture,
  queueObjectRemoval,
} from '@/features/ai/object-removal-functions'
import { followJob } from '@/features/jobs/follow-job'
import { cancelJob } from '@/features/jobs/job-functions'
import { defaultInpaintModel } from '@/lib/ai/inpaint-catalogue'
import { JobState } from '@/server/jobs/job-types'

const FAILED = 'Object removal failed.'

/** What Object removal is doing, for its progress bar. */
export enum ObjectRemovalPhase {
  Downloading = 'downloading',
  Working = 'working',
  /** Working on the server's CPU: the graphics card had too little free memory (AI tools decision 49). */
  WorkingOnCpu = 'working-on-cpu',
}

export type ObjectRemovalProgress = (
  phase: ObjectRemovalPhase,
  fraction: number,
) => void

/** Object removal stopped with a reason to show. */
export class ObjectRemovalError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ObjectRemovalError'
  }
}

/** The pixel layer a run fills on. */
export interface ObjectRemovalPlace {
  documentId: string
  layerId: string
}

function cancelOnAbort(id: string, signal: AbortSignal): () => void {
  const stop = (): void => {
    void cancelJob({ data: { id } })
  }
  signal.addEventListener('abort', stop, { once: true })
  return () => signal.removeEventListener('abort', stop)
}

/**
 * One Object removal on the website (AI tools decisions 16 to 20): Apply
 * fills the painted area where the switches say, on the server's GPU or in
 * this browser on WebGPU, which reads the layer's pixels first. Either way the
 * core adds the fill as a new pixel layer above the layer, as one change that
 * reaches every open tab.
 */
export class ObjectRemovalRun {
  readonly #place: ObjectRemovalPlace
  readonly #browser: boolean

  constructor(place: ObjectRemovalPlace, where: { browser: boolean }) {
    this.#place = place
    this.#browser = where.browser
  }

  /** Fills the area and adds the new layer; resolves once the change is made, or stopped. */
  async apply(
    area: ObjectArea,
    signal: AbortSignal,
    onProgress: ObjectRemovalProgress,
  ): Promise<void> {
    const request = { ...this.#place, area }
    if (!this.#browser) {
      const queued = await queueObjectRemoval({ data: request })
      const done = cancelOnAbort(queued.id, signal)
      try {
        const ended = await followJob(queued.id, signal, (job) =>
          onProgress(
            job.ranOnCpu
              ? ObjectRemovalPhase.WorkingOnCpu
              : ObjectRemovalPhase.Working,
            job.progress,
          ),
        )
        if (ended?.state === JobState.Failed)
          throw new ObjectRemovalError(ended.error ?? FAILED)
      } finally {
        done()
      }
      return
    }
    const { picture, left, top } = await objectRemovalLayerPicture({
      data: this.#place,
    })
    if (signal.aborted) return
    const pixels = await decodedPixels(bytesOf(picture))
    const greys = rasterArea(area, {
      left,
      top,
      width: pixels.width,
      height: pixels.height,
    })
    if (!greys.some((grey) => grey > 0))
      throw new ObjectRemovalError(NOTHING_TO_REMOVE)
    const fill = await browserInpaint(
      defaultInpaintModel(AiToolId.ObjectRemoval),
      pixels.data,
      pixels.width,
      pixels.height,
      greys,
      (fraction) => onProgress(ObjectRemovalPhase.Downloading, fraction),
    )
    if (signal.aborted) return
    onProgress(ObjectRemovalPhase.Working, 1)
    const png = await encodedPicture(fill.data, fill.width, fill.height)
    await addObjectRemovalFill({ data: { request, fill: base64Of(png) } })
  }
}
