import type { ObjectArea } from '@/features/ai/object-area'
import { queueGenerativeFill } from '@/features/ai/generative-fill-functions'
import { followJob } from '@/features/jobs/follow-job'
import { cancelJob } from '@/features/jobs/job-functions'
import { JobState } from '@/server/jobs/job-types'

const FAILED = 'Generative fill failed.'

/** What generative fill is doing, for its progress bar. */
export enum GenerativeFillPhase {
  Working = 'working',
  /** Working on the server's CPU: the graphics card had too little free memory (AI tools decision 49). */
  WorkingOnCpu = 'working-on-cpu',
}

export type GenerativeFillProgress = (
  phase: GenerativeFillPhase,
  fraction: number,
) => void

/** Generative fill stopped with a reason to show. */
export class GenerativeFillError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GenerativeFillError'
  }
}

/** The pixel layer a fill paints on. */
export interface GenerativeFillPlace {
  documentId: string
  layerId: string
}

/** What to fill: the area, what to paint there, and the seed, a new one when left out. */
export interface GenerativeFillAsk {
  area: ObjectArea
  prompt: string
  seed?: number
}

function cancelOnAbort(id: string, signal: AbortSignal): () => void {
  const stop = (): void => {
    void cancelJob({ data: { id } })
  }
  signal.addEventListener('abort', stop, { once: true })
  return () => signal.removeEventListener('abort', stop)
}

/**
 * One generative fill on the website (AI tools decisions 104 and 105): it
 * always runs on the server's GPU, which adds the fill as a new pixel layer
 * above the layer, as one change that reaches every open tab.
 */
export class GenerativeFillRun {
  readonly #place: GenerativeFillPlace

  constructor(place: GenerativeFillPlace) {
    this.#place = place
  }

  /** Fills the area and adds the new layer; resolves with the seed it filled with once the change is made, or undefined when stopped. */
  async generate(
    ask: GenerativeFillAsk,
    signal: AbortSignal,
    onProgress: GenerativeFillProgress,
  ): Promise<number | undefined> {
    const { job, seed } = await queueGenerativeFill({
      data: { ...this.#place, ...ask },
    })
    const done = cancelOnAbort(job.id, signal)
    try {
      const ended = await followJob(job.id, signal, (followed) =>
        onProgress(
          followed.ranOnCpu
            ? GenerativeFillPhase.WorkingOnCpu
            : GenerativeFillPhase.Working,
          followed.progress,
        ),
      )
      if (ended?.state === JobState.Failed)
        throw new GenerativeFillError(ended.error ?? FAILED)
      return signal.aborted || ended === undefined ? undefined : seed
    } finally {
      done()
    }
  }
}
