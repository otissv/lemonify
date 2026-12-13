import { AiToolId } from '@/features/ai/ai-tools'
import {
  base64Of,
  bytesOf,
  decodedGreys,
  decodedPixels,
  encodedMatte,
} from '@/features/ai/browser-pictures'
import {
  browserSegment,
  forgetBrowserPictures,
} from '@/features/ai/browser-segment'
import { shiftedPrompt } from '@/features/ai/click-prompt'
import type { ClickPrompt } from '@/features/ai/click-prompt'
import type { ClickSelectTarget } from '@/features/ai/click-select'
import {
  addClickSelectMatte,
  clickSelectLayerPicture,
  queueClickSelect,
  queueClickSelectPreview,
} from '@/features/ai/click-select-functions'
import { maskPreviewUrl } from '@/features/documents/image-urls'
import { followJob, waitForJob } from '@/features/jobs/follow-job'
import { cancelJob } from '@/features/jobs/job-functions'
import type { ColourRangeJoin } from '@/features/masks/colour-range'
import { defaultSegmentModel } from '@/lib/ai/segment-catalogue'
import { JobKind, JobState } from '@/server/jobs/job-types'

const FAILED = 'Click to select failed.'
const PREVIEW_TYPE = 'image/webp'

/** What Click to select is doing, for its progress bar. */
export enum ClickSelectPhase {
  Downloading = 'downloading',
  Working = 'working',
  /** Working on the server's CPU: the graphics card had too little free memory (AI tools decision 49). */
  WorkingOnCpu = 'working-on-cpu',
}

export type ClickSelectProgress = (
  phase: ClickSelectPhase,
  fraction: number,
) => void

/** Click to select stopped with a reason to show. */
export class ClickSelectError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ClickSelectError'
  }
}

/** What the clicks select, as greys of the pixel layer's own pixels, and where those start in the layer's coordinates. */
export interface SelectionGreys {
  greys: Uint8Array
  width: number
  height: number
  left: number
  top: number
}

interface LayerPixels {
  pixels: ImageData
  left: number
  top: number
}

/** What a run is for: the step whose mask it joins and the pixel layer it selects on. */
export type ClickSelectPlace = Required<
  Pick<ClickSelectTarget, 'documentId' | 'stepId' | 'fromId'>
>

/** Stops the Job when the caller stops waiting for it, until `done` is called. */
function cancelOnAbort(id: string, signal: AbortSignal): () => void {
  const stop = (): void => {
    void cancelJob({ data: { id } })
  }
  signal.addEventListener('abort', stop, { once: true })
  return () => signal.removeEventListener('abort', stop)
}

/**
 * One Click to select on the website, from opening it to Apply or Cancel
 * (AI tools decisions 7, 12 to 15). Each set of clicks is previewed where the
 * switches say: on the server's GPU, which keeps the picture it encoded on
 * the first click, or in this browser on WebGPU, which reads the layer's
 * pixels once. Apply adds the selection to the mask through the core either
 * way, as one change that reaches every open tab.
 */
export class ClickSelectRun {
  readonly #place: ClickSelectPlace
  readonly #browser: boolean
  #picture: Promise<LayerPixels> | undefined
  #last: { prompt: string; selection: SelectionGreys } | undefined

  constructor(place: ClickSelectPlace, where: { browser: boolean }) {
    this.#place = place
    this.#browser = where.browser
  }

  /** What the clicks select so far; undefined when `signal` aborted first. */
  preview(
    prompt: ClickPrompt,
    signal: AbortSignal,
    onProgress: ClickSelectProgress,
  ): Promise<SelectionGreys | undefined> {
    return this.#browser
      ? this.#browserSelection(prompt, signal, onProgress)
      : this.#onServer(prompt, signal)
  }

  /** Adds what the clicks select to the mask; resolves once the change is made, or stopped. */
  async apply(
    prompt: ClickPrompt,
    join: ColourRangeJoin,
    signal: AbortSignal,
    onProgress: ClickSelectProgress,
  ): Promise<void> {
    const request = { ...this.#place, prompt, ...join }
    if (!this.#browser) {
      const queued = await queueClickSelect({ data: request })
      const done = cancelOnAbort(queued.id, signal)
      try {
        const ended = await followJob(queued.id, signal, (job) =>
          onProgress(
            job.ranOnCpu
              ? ClickSelectPhase.WorkingOnCpu
              : ClickSelectPhase.Working,
            job.progress,
          ),
        )
        if (ended?.state === JobState.Failed)
          throw new ClickSelectError(ended.error ?? FAILED)
      } finally {
        done()
      }
      return
    }
    const selection = await this.#browserSelection(prompt, signal, onProgress)
    if (selection === undefined || signal.aborted) return
    const matte = await encodedMatte(
      selection.greys,
      selection.width,
      selection.height,
    )
    await addClickSelectMatte({ data: { request, matte: base64Of(matte) } })
  }

  /** Reads the layer's pixels again on the next preview, as after the layer changed. */
  forgetLayer(): void {
    this.#picture = undefined
    this.#last = undefined
  }

  /** Frees what this browser encoded for the run. */
  async close(): Promise<void> {
    this.#last = undefined
    this.#picture = undefined
    await forgetBrowserPictures()
  }

  async #onServer(
    prompt: ClickPrompt,
    signal: AbortSignal,
  ): Promise<SelectionGreys | undefined> {
    const queued = await queueClickSelectPreview({
      data: { ...this.#place, prompt },
    })
    const done = cancelOnAbort(queued.id, signal)
    try {
      const ended = await waitForJob(queued.id, signal)
      if (ended === undefined || signal.aborted) return undefined
      if (ended.state !== JobState.Done)
        throw new ClickSelectError(ended.error ?? FAILED)
      const { result } = ended
      if (result?.kind !== JobKind.AiMaskPreview)
        throw new ClickSelectError(FAILED)
      const response = await fetch(
        maskPreviewUrl(this.#place.documentId, result.key),
        { signal },
      )
      if (!response.ok) throw new ClickSelectError(FAILED)
      const decoded = await decodedGreys(
        new Uint8Array(await response.arrayBuffer()),
        PREVIEW_TYPE,
      )
      return { ...decoded, left: result.left, top: result.top }
    } finally {
      done()
    }
  }

  async #browserSelection(
    prompt: ClickPrompt,
    signal: AbortSignal,
    onProgress: ClickSelectProgress,
  ): Promise<SelectionGreys | undefined> {
    const key = JSON.stringify(prompt)
    if (this.#last?.prompt === key) return this.#last.selection
    const { pixels, left, top } = await this.#layerPixels()
    if (signal.aborted) return undefined
    const greys = await browserSegment(
      defaultSegmentModel(AiToolId.ClickSelect),
      pixels.data,
      pixels.width,
      pixels.height,
      shiftedPrompt(prompt, { x: -left, y: -top }),
      (fraction) => onProgress(ClickSelectPhase.Downloading, fraction),
    )
    if (signal.aborted) return undefined
    const selection = {
      greys,
      width: pixels.width,
      height: pixels.height,
      left,
      top,
    }
    this.#last = { prompt: key, selection }
    return selection
  }

  #layerPixels(): Promise<LayerPixels> {
    this.#picture ??= clickSelectLayerPicture({
      data: { documentId: this.#place.documentId, layerId: this.#place.fromId },
    }).then(async ({ picture, left, top }) => ({
      pixels: await decodedPixels(bytesOf(picture)),
      left,
      top,
    }))
    this.#picture.catch(() => {
      this.#picture = undefined
    })
    return this.#picture
  }
}
