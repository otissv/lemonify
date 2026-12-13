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
import type { DrawnTile } from '@/features/pipeline/plan/render-request'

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
  /** Portrait focus steps whose depth was worked out from another picture (AI tools decision 30). */
  outOfDateDepthIds: ReadonlyArray<string>
  problems: ReadonlyArray<StepProblem>
  error?: string
}

/** Tiles of one level of a picture the browser engine drew, each by where it is at that level and the key of its frame. */
export type FrameTiles = {
  level: number
  /** The picture's size at that level. */
  drawn: PictureSize
  tiles: ReadonlyArray<DrawnTile>
}

/**
 * A picture the browser engine drew for a document, handed over to be shown
 * (sections 4 and 5.1 of the browser preview to-do): the whole picture small,
 * and the tiles on screen as sharp as the screen shows them (decision 27).
 */
export type EngineFrame = {
  /** Names the picture, whatever part of it is drawn: the same key is the same picture. */
  key: string
  /** The size of what it shows in its own pixels. */
  size: PictureSize
  /** The whole picture in one tile, under the rest. */
  overview: FrameTiles
  /** The tiles on screen, when the whole picture small is not sharp enough. */
  detail?: FrameTiles
  /** The frame of every tile, by its key; whoever replaces the frame closes those the next one does not keep. */
  bitmaps: ReadonlyMap<string, ImageBitmap>
  /** The step picture it is, or undefined when it is the whole document. */
  view?: StepView
}

/** Where the tiles of one level of a picture are, without what each shows. */
export type TilePlaces = {
  level: number
  /** The picture's size at that level. */
  drawn: PictureSize
  tiles: ReadonlyArray<Omit<DrawnTile, 'key'>>
}

/**
 * What the page lays out to show a picture the browser engine drew: its
 * size, where its tiles are and which step picture it is, and nothing of
 * what the tiles show. It stays the very same from one drawing to the next
 * while none of that changes, as while a stroke is drawn, so React draws
 * nothing again for a new frame; the tiles draw each frame themselves
 * (decision 41 of the browser preview to-do).
 */
export type ShownFrame = {
  /** Names the picture without the strokes being drawn on it: the same name is the same picture, with more or less of a stroke on it. */
  picture: string
  /** The size of what it shows in its own pixels. */
  size: PictureSize
  overview: TilePlaces
  detail?: TilePlaces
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
  outOfDateDepthIds: ReadonlyArray<string>
  problems: ReadonlyArray<StepProblem>
  error?: string
}

/** What the browser engine shows for a document, as the page lays it out; the last frame stays while the next is drawn or fails. */
export type EnginePreview = {
  status: PreviewStatus
  shown?: ShownFrame
  error?: string
}

/** A frame the engine drew, handed over to be shown. */
export type DrawnPreview = {
  status: PreviewStatus
  frame: EngineFrame
  /** The frame has strokes being drawn on it, so it is the picture shown before with more of them, not a new picture. */
  strokes?: true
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

/** Who draws a step's small picture while a browser engine draws the canvas (decisions 12 and 36 of the browser preview to-do). */
export enum ThumbnailFrom {
  /** The engine, as the canvas is drawn. */
  Engine = 'engine',
  /** The server's thumbnail job: the step has no browser version. */
  Server = 'server',
  /** No one: the step is off, not set up, or has nothing to show. */
  None = 'none',
}

/** One small picture: after a step, or of what it acts on when `before`. */
export type ThumbnailId = {
  stepId: string
  before?: true
}

/** A small picture the engine drew, as the step list shows it. */
export type DrawnThumbnail = {
  /** Names what it shows: the same key is the same picture. */
  key: string
  /** An object URL of the picture, which whoever replaces it revokes. */
  url: string
  /** The size of what it shows in its own pixels, before it was made small. */
  size: PictureSize
}

/** A step's small picture while a browser engine draws the canvas: who draws it, and the picture once there is one. */
export type EngineThumbnail = ThumbnailId & {
  from: ThumbnailFrom
  picture?: DrawnThumbnail
}

/** What the server is asked for while a browser engine draws the canvas: the small pictures of the steps it has no browser version of, and the pictures through them as tiles (decision 36). */
export type ServerThumbnailAsk = {
  stepIds: ReadonlyArray<string>
  beforeStepIds: ReadonlyArray<string>
  tileStepIds: ReadonlyArray<string>
}

/** The small pictures of a document's steps while a browser engine draws its canvas, and what the server is asked for with them. */
export type EngineThumbnails = {
  ask: ServerThumbnailAsk
  thumbnails: ReadonlyArray<EngineThumbnail>
}

/** The server's picture through a step at full size as tiles, which the engine draws the small pictures after it on (decision 36). */
export type ThumbnailTiles = {
  stepId: string
  key: string
  size: PictureSize
}

/** The AI step running for a document; the next pending ones follow it. */
export type AiRun = {
  jobId: string | null
  stepId: string
  state: JobState | 'starting'
  progress: number
  /** The server ran the model on the CPU (AI tools decision 49). */
  ranOnCpu?: boolean
  error?: string
}
