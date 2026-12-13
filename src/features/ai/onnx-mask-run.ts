import { AI_TOOLS } from '@/features/ai/ai-tools'
import { browserMatte } from '@/features/ai/browser-onnx'
import {
  base64Of,
  bytesOf,
  decodedPixels,
  encodedMatte,
} from '@/features/ai/browser-pictures'
import type { OnnxMaskRequest } from '@/features/ai/onnx-mask'
import {
  addOnnxMask,
  onnxMaskLayerPicture,
  queueOnnxMask,
} from '@/features/ai/onnx-mask-functions'
import { cancelJob } from '@/features/jobs/job-functions'
import { followJob } from '@/features/jobs/follow-job'
import {
  OnnxRunsOn,
  defaultOnnxModel,
  findOnnxModel,
} from '@/lib/ai/onnx-catalogue'
import { JobState } from '@/server/jobs/job-types'

/** What an ONNX mask tool is doing, for its progress bar. */
export enum OnnxMaskPhase {
  Downloading = 'downloading',
  Working = 'working',
  /** Working on the server's CPU: the graphics card had too little free memory (AI tools decision 49). */
  WorkingOnCpu = 'working-on-cpu',
}

export type OnnxMaskProgress = (phase: OnnxMaskPhase, fraction: number) => void

/** An ONNX mask tool stopped with a reason to show. */
export class OnnxMaskError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OnnxMaskError'
  }
}

function failed(request: OnnxMaskRequest): string {
  return `${AI_TOOLS[request.tool].label} failed.`
}

async function onServer(
  request: OnnxMaskRequest,
  signal: AbortSignal,
  onProgress: OnnxMaskProgress,
): Promise<void> {
  const queued = await queueOnnxMask({ data: request })
  const stop = (): void => {
    void cancelJob({ data: { id: queued.id } })
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    const ended = await followJob(queued.id, signal, (job) => {
      onProgress(
        job.ranOnCpu ? OnnxMaskPhase.WorkingOnCpu : OnnxMaskPhase.Working,
        job.progress,
      )
    })
    if (ended?.state === JobState.Failed)
      throw new OnnxMaskError(ended.error ?? failed(request))
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

async function inBrowser(
  request: OnnxMaskRequest,
  signal: AbortSignal,
  onProgress: OnnxMaskProgress,
): Promise<void> {
  const model =
    request.model === undefined
      ? defaultOnnxModel(request.tool, OnnxRunsOn.Browser)
      : findOnnxModel(request.tool, request.model, OnnxRunsOn.Browser)
  if (model === undefined)
    throw new OnnxMaskError(`There is no model "${request.model}".`)
  const picture = await onnxMaskLayerPicture({
    data: {
      documentId: request.documentId,
      layerId: request.fromId ?? request.stepId,
    },
  })
  const pixels = await decodedPixels(bytesOf(picture))
  if (signal.aborted) return
  onProgress(OnnxMaskPhase.Downloading, 0)
  const greys = await browserMatte(
    model,
    pixels.data,
    pixels.width,
    pixels.height,
    (fraction) => onProgress(OnnxMaskPhase.Downloading, fraction),
  )
  if (signal.aborted) return
  onProgress(OnnxMaskPhase.Working, 1)
  const matte = await encodedMatte(greys, pixels.width, pixels.height)
  await addOnnxMask({ data: { request, matte: base64Of(matte) } })
}

/**
 * An ONNX mask tool, Remove background, Depth map or Sky selection, on a
 * step's mask (AI tools decisions 1, 4, 5, 7, 21 to 23 and 31 to 33): on the server's GPU as a Job, or
 * in this browser on WebGPU, as the switches say. Either way the core adds
 * the plane to the mask as one change, which reaches every open tab.
 * Resolves once the change is made, or stopped.
 */
export function runOnnxMask(
  request: OnnxMaskRequest,
  where: { browser: boolean },
  signal: AbortSignal,
  onProgress: OnnxMaskProgress,
): Promise<void> {
  return where.browser
    ? inBrowser(request, signal, onProgress)
    : onServer(request, signal, onProgress)
}
