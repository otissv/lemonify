import type { JobState } from '@/server/jobs/job-types'

export enum PreviewStatus {
  Rendering = 'rendering',
  Ready = 'ready',
  Failed = 'failed',
}

/** Why the server left a step out of the picture. */
export type StepProblem = { stepId: string; message: string }

import type { StepView } from '@/features/overlay/step-view'
import type { BrowserRenderPlan } from '@/features/pipeline/plan/browser-plan'

export type { PictureSize } from '@/features/pipeline/canvas'
import type { PictureSize } from '@/features/pipeline/canvas'

/** A document's rendered pipeline; the last good picture stays while a new one is made or fails. */
export type DocumentPreview = {
  status: PreviewStatus
  /** The key of the picture, once one was made. */
  key?: string
  /** The picture's size in its own pixels, which the preview may have shrunk to be shown. */
  size?: PictureSize
  /** The step picture the canvas shows, or undefined when it is the whole document. Set with the picture. */
  view?: StepView
  /** Enabled AI steps with no result yet; the picture stops before the first. */
  pendingStepIds: ReadonlyArray<string>
  /** Document layers and workflow layers whose picture waits for one of those steps, in what they use. */
  waitingLayerIds: ReadonlyArray<string>
  problems: ReadonlyArray<StepProblem>
  error?: string
}

/** A picture the browser engine drew for a document, handed over to be shown (section 4 of the browser preview to-do). */
export type EngineFrame = {
  /** The render key of what it shows: the same key is the same picture. */
  key: string
  /** The engine's picture at the preview size; whoever replaces the frame closes it. */
  bitmap: ImageBitmap
  /** The size of what it shows in its own pixels, which the preview size is smaller than. */
  size: PictureSize
  /** The step picture it is, or undefined when it is the whole document. */
  view?: StepView
}

/** The browser's plan of the picture the canvas shows, and what the whole pipeline waits for (section 3 of the browser preview to-do). */
export type BrowserPlanned = {
  /** Undefined until it is planned, or when it could not be. */
  plan?: BrowserRenderPlan
  /** The step picture planned, or undefined when it is the whole document. */
  view?: StepView
  /** Enabled AI steps with no result yet, in the whole pipeline. */
  pendingStepIds: ReadonlyArray<string>
  waitingLayerIds: ReadonlyArray<string>
  problems: ReadonlyArray<StepProblem>
  error?: string
}

/** What the browser engine shows for a document; the last frame stays while the next is drawn or fails. */
export type EnginePreview = {
  status: PreviewStatus
  frame?: EngineFrame
  error?: string
}

/** The server's picture through the last step the browser cannot draw, which the engine draws the rest on (decision 5). */
export type ServerPicture = {
  status: PreviewStatus
  /** The step the picture goes through. */
  throughStepId: string
  /** The render key of the picture, once one was made. */
  key?: string
  /** Its size in its own pixels, there with the key. */
  size?: PictureSize
  error?: string
}

/** Small pictures of each step; a step with a null key could not be shown yet. */
export type DocumentThumbnails = ReadonlyArray<{
  stepId: string
  key: string | null
  /** The picture is of what the step acts on, not of what it leaves. */
  before?: true
  /** The size of the picture in its own pixels; there with the key. */
  size?: PictureSize
}>

/** The AI step running for a document; the next pending ones follow it. */
export type AiRun = {
  jobId: string | null
  stepId: string
  state: JobState | 'starting'
  progress: number
  error?: string
}
