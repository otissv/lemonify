import { AiToolId } from '@/features/ai/ai-tools'
import { browserMatte } from '@/features/ai/browser-onnx'
import {
  base64Of,
  bytesOf,
  decodedPixels,
  encodedMatte,
} from '@/features/ai/browser-pictures'
import { cancelJob } from '@/features/jobs/job-functions'
import { followJob } from '@/features/jobs/follow-job'
import {
  portraitPictureBefore,
  queuePortraitDepth,
  savePortraitDepth,
} from '@/features/portrait-focus/portrait-focus-functions'
import { OnnxRunsOn, defaultOnnxModel } from '@/lib/ai/onnx-catalogue'
import { JobState } from '@/server/jobs/job-types'

/** What working out a depth is doing, for its progress. */
export enum DepthRunPhase {
  Downloading = 'downloading',
  Working = 'working',
  /** Working on the server's CPU: the graphics card had too little free memory (AI tools decision 49). */
  WorkingOnCpu = 'working-on-cpu',
}

export type DepthRunProgress = (phase: DepthRunPhase, fraction: number) => void

const FAILED = 'The depth could not be worked out.'

/** Working out a depth stopped with a reason to show. */
export class PortraitDepthError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PortraitDepthError'
  }
}

/** The Portrait focus step whose depth is worked out. */
export interface DepthTargetIds {
  documentId: string
  stepId: string
}

async function onServer(
  target: DepthTargetIds,
  signal: AbortSignal,
  onProgress: DepthRunProgress,
): Promise<void> {
  const queued = await queuePortraitDepth({ data: target })
  const stop = (): void => {
    void cancelJob({ data: { id: queued.id } })
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    const ended = await followJob(queued.id, signal, (job) => {
      onProgress(
        job.ranOnCpu ? DepthRunPhase.WorkingOnCpu : DepthRunPhase.Working,
        job.progress,
      )
    })
    if (ended?.state === JobState.Failed)
      throw new PortraitDepthError(ended.error ?? FAILED)
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

async function inBrowser(
  target: DepthTargetIds,
  signal: AbortSignal,
  onProgress: DepthRunProgress,
): Promise<void> {
  const model = defaultOnnxModel(AiToolId.DepthMap, OnnxRunsOn.Browser)
  const before = await portraitPictureBefore({ data: target })
  const pixels = await decodedPixels(bytesOf(before.picture))
  if (signal.aborted) return
  onProgress(DepthRunPhase.Downloading, 0)
  const greys = await browserMatte(
    model,
    pixels.data,
    pixels.width,
    pixels.height,
    (fraction) => onProgress(DepthRunPhase.Downloading, fraction),
  )
  if (signal.aborted) return
  onProgress(DepthRunPhase.Working, 1)
  const depth = await encodedMatte(greys, pixels.width, pixels.height)
  await savePortraitDepth({
    data: {
      request: { ...target, from: before.from },
      depth: base64Of(depth),
    },
  })
}

/**
 * Works out a Portrait focus step's depth (AI tools decisions 25, 28 and 30)
 * with the Depth map model: on the server's GPU as a Job, or in this browser
 * on WebGPU, as the switches say. Either way the core saves it to the
 * library and keeps it in the step as one change, which reaches every open
 * tab. Resolves once the change is made, or stopped.
 */
export function runPortraitDepth(
  target: DepthTargetIds,
  where: { browser: boolean },
  signal: AbortSignal,
  onProgress: DepthRunProgress,
): Promise<void> {
  return where.browser
    ? inBrowser(target, signal, onProgress)
    : onServer(target, signal, onProgress)
}
