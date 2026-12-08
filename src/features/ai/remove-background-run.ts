import { browserMatte } from '@/features/ai/browser-onnx'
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
const BYTE_MAX = 255
const RGBA = 4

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

function base64Of(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let at = 0; at < bytes.length; at += chunk)
    binary += String.fromCharCode(...bytes.subarray(at, at + chunk))
  return btoa(binary)
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** The PNG's pixels as RGBA, as drawn without colour conversion or premultiplying. */
async function decodedPixels(png: Uint8Array<ArrayBuffer>): Promise<ImageData> {
  const bitmap = await createImageBitmap(
    new Blob([png], { type: 'image/png' }),
    {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    },
  )
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')
    if (context === null)
      throw new RemoveBackgroundError('The browser could not read the layer.')
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}

async function encodedMatte(
  greys: Uint8Array,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const rgba = new Uint8ClampedArray(width * height * RGBA)
  for (let index = 0; index < greys.length; index += 1) {
    const grey = greys[index] ?? 0
    rgba.set([grey, grey, grey, BYTE_MAX], index * RGBA)
  }
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (context === null)
    throw new RemoveBackgroundError('The browser could not write the matte.')
  context.putImageData(new ImageData(rgba, width, height), 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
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
