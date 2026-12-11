import { browserMatte } from '@/features/ai/browser-onnx'
import {
  base64Of,
  bytesOf,
  decodedPixels,
  encodedMatte,
} from '@/features/ai/browser-pictures'
import {
  addRemoveBackgroundMatte,
  queueRemoveBackground,
  removeBackgroundLayerPicture,
} from '@/features/ai/remove-background-functions'
import type { RemoveBackgroundRequest } from '@/features/ai/remove-background'
import { AiToolId } from '@/features/ai/ai-tools'
import { cancelJob } from '@/features/jobs/job-functions'
import { followJob } from '@/features/jobs/follow-job'
import {
  OnnxRunsOn,
  defaultOnnxModel,
  findOnnxModel,
} from '@/lib/ai/onnx-catalogue'
import { JobState } from '@/server/jobs/job-types'

const FAILED = 'Remove background failed.'

/** What Remove background is doing, for its progress bar. */
export enum RemoveBackgroundPhase {
  Downloading = 'downloading',
  Working = 'working',
}

export type RemoveBackgroundProgress = (
  phase: RemoveBackgroundPhase,
  fraction: number,
) => void

/** Remove background stopped with a reason to show. */
export class RemoveBackgroundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RemoveBackgroundError'
  }
}

async function onServer(
  request: RemoveBackgroundRequest,
  signal: AbortSignal,
  onProgress: RemoveBackgroundProgress,
): Promise<void> {
  const queued = await queueRemoveBackground({ data: request })
  const stop = (): void => {
    void cancelJob({ data: { id: queued.id } })
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    const ended = await followJob(queued.id, signal, (job) => {
      onProgress(RemoveBackgroundPhase.Working, job.progress)
    })
    if (ended?.state === JobState.Failed)
      throw new RemoveBackgroundError(ended.error ?? FAILED)
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

async function inBrowser(
  request: RemoveBackgroundRequest,
  signal: AbortSignal,
  onProgress: RemoveBackgroundProgress,
): Promise<void> {
  const model =
    request.model === undefined
      ? defaultOnnxModel(AiToolId.RemoveBackground, OnnxRunsOn.Browser)
      : findOnnxModel(
          AiToolId.RemoveBackground,
          request.model,
          OnnxRunsOn.Browser,
        )
  if (model === undefined)
    throw new RemoveBackgroundError(`There is no model "${request.model}".`)
  const picture = await removeBackgroundLayerPicture({
    data: {
      documentId: request.documentId,
      layerId: request.fromId ?? request.stepId,
    },
  })
  const pixels = await decodedPixels(bytesOf(picture))
  if (signal.aborted) return
  onProgress(RemoveBackgroundPhase.Downloading, 0)
  const greys = await browserMatte(
    model,
    pixels.data,
    pixels.width,
    pixels.height,
    (fraction) => onProgress(RemoveBackgroundPhase.Downloading, fraction),
  )
  if (signal.aborted) return
  onProgress(RemoveBackgroundPhase.Working, 1)
  const matte = await encodedMatte(greys, pixels.width, pixels.height)
  await addRemoveBackgroundMatte({
    data: { request, matte: base64Of(matte) },
  })
}

/**
 * Remove background on a step's mask (AI tools decisions 1, 4, 5 and 7): on
 * the server's GPU as a Job, or in this browser on WebGPU, as the switches
 * say. Either way the core adds the matte to the mask as one change, which
 * reaches every open tab. Resolves once the change is made, or stopped.
 */
export function runRemoveBackground(
  request: RemoveBackgroundRequest,
  where: { browser: boolean },
  signal: AbortSignal,
  onProgress: RemoveBackgroundProgress,
): Promise<void> {
  return where.browser
    ? inBrowser(request, signal, onProgress)
    : onServer(request, signal, onProgress)
}
