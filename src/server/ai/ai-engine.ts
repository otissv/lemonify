import type {
  AiCatalogue,
  AiToolId,
  AiToolSettings,
} from '@/features/ai/ai-tools'

import type { CpuReason } from './placed-sessions.ts'

/** One image for an AI tool: where to read it and where to write the finished PNG. */
export interface AiImageRequest {
  /** Names the image in the answer; unique within a batch. */
  id: string
  input: string
  output: string
}

/** Images that share a tool and settings, so an engine can load its model once for all of them. */
export interface AiBatch {
  tool: AiToolId
  settings: AiToolSettings
  requests: ReadonlyArray<AiImageRequest>
}

export interface AiImageResult {
  id: string
  width: number
  height: number
}

export interface RunningAi {
  result: Promise<ReadonlyArray<AiImageResult>>
  /** Stops the work; `result` then rejects with `AiCancelledError`. */
  cancel(): void
}

/** Called with how much of the batch is done, from 0 to 1. */
export type AiProgressListener = (fraction: number) => void

/** Called when a model that should run on the GPU runs on the CPU instead, with why (AI tools decision 49). */
export type AiCpuListener = (reason: CpuReason) => void

/** Runs AI tools. One adapter exists per tool family: Upscayl for Upscale, ONNX Runtime for the tools after it (AI tools decisions 2 and 3). */
export interface AiEngine {
  run(
    batch: AiBatch,
    onProgress: AiProgressListener,
    onCpu?: AiCpuListener,
  ): RunningAi
  /** Frees what the engine holds, such as loaded models; it is not used again. */
  close?(): Promise<void>
  /** Frees the graphics memory its loaded models hold, for a tool that needs the card to itself (AI tools decision 101); they load again when next used. */
  releaseGpu?(): Promise<void>
}

/** An engine whose tools are AI steps, which also lists the models a step can choose. */
export interface AiStepEngine extends AiEngine {
  /** The models a tool offers and its default, for the Tools panel and the CLI. */
  catalogue(tool: AiToolId): Promise<AiCatalogue>
}

/** The AI tool stopped before it finished because it was cancelled. */
export class AiCancelledError extends Error {
  constructor() {
    super('The AI step was cancelled.')
    this.name = 'AiCancelledError'
  }
}

/** The AI tool could not process the images; the message says why in plain words. */
export class AiEngineError extends Error {
  /** What went wrong and what the server's owner can do, for the log only; the message is what the person is shown. */
  readonly detail: string | undefined

  constructor(message: string, options?: ErrorOptions & { detail?: string }) {
    super(message, options)
    this.name = 'AiEngineError'
    this.detail = options?.detail
  }
}
