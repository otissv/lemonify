import { z } from 'zod'

import {
  AiToolId,
  ClickSelectSettingsSchema,
  GenerativeFillSettingsSchema,
  ObjectRemovalSettingsSchema,
  OnnxMaskSettingsSchema,
} from '@/features/ai/ai-tools'
import { ColourRangeJoinSchema } from '@/features/masks/colour-range'
import type { WorkerPool } from '@/features/ai/ai-tools'
import { ExportSettingsSchema } from '@/features/export/export-settings'
import { pictureSizeSchema } from '@/features/pipeline/canvas'

export enum JobKind {
  Preview = 'preview',
  Thumbnail = 'thumbnail',
  WorkflowThumbnail = 'workflow-thumbnail',
  WorkflowPreview = 'workflow-preview',
  AiStep = 'ai-step',
  Export = 'export',
  RunItem = 'run-item',
  /** An uploaded image or AI result as the browser engines read it (decision 4 of the browser preview to-do). */
  PreviewCopy = 'preview-copy',
  /** An AI tool's matte of a pixel layer, added to a step's mask (AI tools decision 5). */
  AiMask = 'ai-mask',
  /** An AI mask tool's matte of a pixel layer, kept as a render for the page to show while the person works, without changing the document (AI tools decision 13). */
  AiMaskPreview = 'ai-mask-preview',
  /** An AI tool's picture of a pixel layer, added as a new pixel layer above it (AI tools decision 19). */
  AiLayer = 'ai-layer',
  /** The depth a Portrait focus step blurs by, worked out once from the picture before it and kept in the step (AI tools decisions 25 and 30). */
  PortraitDepth = 'portrait-depth',
  /** Search by meaning's numbers of a newly added picture, or of every picture of the User still waiting (AI tools decision 80). */
  SearchPictures = 'search-pictures',
  /** Search by meaning's numbers of a search text, for the person waiting on the search (AI tools decisions 78 and 81). */
  SearchText = 'search-text',
  /** Captions of a newly added picture, or of every picture of the User still waiting (AI tools decision 88). */
  CaptionPictures = 'caption-pictures',
  /** The text in a newly added picture, or in every picture of the User not yet read with their script (AI tools decision 95). */
  ReadText = 'read-text',
}

export enum JobState {
  Waiting = 'waiting',
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
  Cancelled = 'cancelled',
}

export const TERMINAL_STATES: ReadonlyArray<JobState> = [
  JobState.Done,
  JobState.Failed,
  JobState.Cancelled,
]

/** Lower runs first. A person waiting on a preview is served before background work. */
export const JOB_PRIORITY: Readonly<Record<JobKind, number>> = {
  [JobKind.Preview]: 0,
  [JobKind.Thumbnail]: 1,
  [JobKind.WorkflowThumbnail]: 1,
  [JobKind.WorkflowPreview]: 0,
  [JobKind.Export]: 2,
  [JobKind.AiStep]: 2,
  [JobKind.RunItem]: 3,
  [JobKind.PreviewCopy]: 1,
  [JobKind.AiMask]: 0,
  [JobKind.AiMaskPreview]: 0,
  [JobKind.AiLayer]: 0,
  [JobKind.PortraitDepth]: 0,
  [JobKind.SearchPictures]: 3,
  [JobKind.SearchText]: 0,
  [JobKind.CaptionPictures]: 3,
  [JobKind.ReadText]: 3,
}

/**
 * Jobs the app queues by itself, one for each image or AI result it stores.
 * They neither count toward a User's limit on waiting Jobs nor are refused
 * by it, so adding a thousand images to a workflow never stops the User's own
 * previews from being queued.
 */
export const UNCOUNTED_JOB_KINDS: ReadonlyArray<JobKind> = [
  JobKind.PreviewCopy,
  JobKind.SearchPictures,
  JobKind.SearchText,
  JobKind.CaptionPictures,
  JobKind.ReadText,
]

export function isCounted(kind: JobKind): boolean {
  return !UNCOUNTED_JOB_KINDS.includes(kind)
}

const id = z.string().min(1)
const revision = z.number().int().nonnegative()

/** The longest search text, in characters (AI tools decision 81). */
export const MAX_SEARCH_TEXT_LENGTH = 200

/** A search text as the search model is given it. */
export const SearchTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_SEARCH_TEXT_LENGTH)

/** What a preview copy is made of: an uploaded image, or an AI result by its key. */
export enum PreviewCopyOf {
  Source = 'source',
  Result = 'result',
}

/** A preview copy is named by this: the hash of an uploaded image's content, or an AI result's key. */
export const PreviewCopyKeySchema = z.string().regex(/^[0-9a-f]{64}$/)

export const PreviewCopyImageSchema = z.discriminatedUnion('of', [
  z.strictObject({ of: z.literal(PreviewCopyOf.Source), sourceId: id }),
  z.strictObject({
    of: z.literal(PreviewCopyOf.Result),
    key: PreviewCopyKeySchema,
  }),
])

export type PreviewCopyImage = z.output<typeof PreviewCopyImageSchema>

/** The AI mask tools and their settings; each engine checks its own settings again. */
const aiMaskTool = {
  tool: z.enum([
    AiToolId.RemoveBackground,
    AiToolId.ClickSelect,
    AiToolId.DepthMap,
    AiToolId.SkySelection,
    AiToolId.PersonSelection,
    AiToolId.FaceSelection,
  ]),
  settings: z.union([OnnxMaskSettingsSchema, ClickSelectSettingsSchema]),
}

/** What a Job is asked to do. A `revision` pins it to one state of its Document. */
/** A Job whose tool adds a new pixel layer above the layer it works on (AI tools decisions 19 and 104). */
const AiLayerPayloadBaseSchema = z.strictObject({
  kind: z.literal(JobKind.AiLayer),
  documentId: id,
  /** The pixel layer the tool works on; the new layer goes above it. */
  layerId: id,
  batchKey: z.string().min(1),
})

export const JobPayloadSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal(JobKind.Preview),
    documentId: id,
    revision,
    /** Show the picture this step acts on instead of the whole Pipeline. */
    beforeStepId: id.optional(),
    /** Show the picture this step leaves, with the steps after it left out. Not together with `beforeStepId`. */
    throughStepId: id.optional(),
    /** Make the picture at full size as tiles, for the browser engines to draw on, instead of the preview shown on the page (decisions 5 and 27 of the browser preview to-do). */
    tiles: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.Thumbnail),
    documentId: id,
    revision,
    stepIds: z.array(id),
    /** Steps to make a picture of what they act on for, apart from the pictures after `stepIds`. */
    beforeStepIds: z.array(id).optional(),
    /** Steps the browser cannot draw, whose picture through them is kept at full size as tiles for the engine to draw the small pictures after them on (decision 36 of the browser preview to-do). */
    tileStepIds: z.array(id).optional(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.WorkflowThumbnail),
    workflowId: id,
    revision,
    nodeIds: z.array(id),
    /** Nodes the browser cannot draw, whose full-size picture is kept as tiles for the engine to draw the small pictures after them on (decision 37 of the browser preview to-do). */
    tileNodeIds: z.array(id).optional(),
    /** The input image drawn in the input layer; the last added when absent. */
    sourceId: id.optional(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.WorkflowPreview),
    workflowId: id,
    revision,
    /** The diagram node whose picture is shown: a step, or the canvas, inputs or output. */
    nodeId: id,
    /** The input image drawn in the input layer; the last added when absent. */
    sourceId: id.optional(),
    /** Make the picture at full size as tiles, for the browser engines to draw the nodes after it on, instead of the preview shown beside the diagram (decision 37 of the browser preview to-do). */
    tiles: z.literal(true).optional(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.AiStep),
    documentId: id,
    revision,
    stepId: id,
    tool: z.enum(AiToolId),
    batchKey: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal(JobKind.Export),
    documentId: id,
    revision,
    settings: ExportSettingsSchema,
    width: z.number().int().positive().optional(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.RunItem),
    workflowRunId: id,
    sourceId: id,
    segment: z.number().int().nonnegative(),
    /** Set on an AI segment so the GPU worker can batch images that share a model. */
    batchKey: z.string().min(1).optional(),
    /** The AI tool of an AI segment, so its batch can be capped by that tool. */
    tool: z.enum(AiToolId).optional(),
    /** The work image the previous segment left for this one; absent on the first. */
    input: z.string().min(1).optional(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.PreviewCopy),
    image: PreviewCopyImageSchema,
  }),
  z.strictObject({
    kind: z.literal(JobKind.PortraitDepth),
    documentId: id,
    /** The Portrait focus step the depth is for. */
    stepId: id,
    tool: z.literal(AiToolId.DepthMap),
    settings: OnnxMaskSettingsSchema,
    batchKey: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal(JobKind.AiMask),
    documentId: id,
    /** The step whose mask the matte is added to; it is given one when it has none. */
    stepId: id,
    /** The pixel layer the matte is worked out from. */
    fromId: id,
    ...aiMaskTool,
    join: ColourRangeJoinSchema,
    batchKey: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal(JobKind.AiMaskPreview),
    documentId: id,
    /** The step whose mask the matte is for, which decides the pixel layers it may be worked out from. */
    stepId: id,
    fromId: id,
    ...aiMaskTool,
    batchKey: z.string().min(1),
  }),
  z.strictObject({
    kind: z.literal(JobKind.SearchPictures),
    /** The search model the numbers are for; a job for another model than the server's does nothing. */
    model: id,
    /** The newly added picture; absent, every picture of the User still waiting. */
    sourceId: id.optional(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.SearchText),
    model: id,
    text: SearchTextSchema,
  }),
  z.strictObject({
    kind: z.literal(JobKind.CaptionPictures),
    /** The caption model; a job for another model than the server's does nothing. */
    model: id,
    /** The newly added picture; absent, every picture of the User still waiting. */
    sourceId: id.optional(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.ReadText),
    /** The script to read with; a job for a script that is no longer the User's does nothing. */
    script: id,
    /** The newly added picture; absent, every picture of the User not yet read with the script. */
    sourceId: id.optional(),
  }),
  z.discriminatedUnion('tool', [
    AiLayerPayloadBaseSchema.extend({
      tool: z.literal(AiToolId.ObjectRemoval),
      settings: ObjectRemovalSettingsSchema,
    }),
    AiLayerPayloadBaseSchema.extend({
      tool: z.literal(AiToolId.GenerativeFill),
      settings: GenerativeFillSettingsSchema,
    }),
  ]),
])

export type JobPayload = z.output<typeof JobPayloadSchema>

const ProblemSchema = z.strictObject({
  stepId: id,
  message: z.string(),
})

/** What a finished Job made: a Render key for a preview or thumbnail, a Result id for the rest. */
export const JobResultSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal(JobKind.Preview),
    key: z.string().min(1),
    /** The size of the picture in its own pixels, before the preview shrank it to be shown. */
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    /** Enabled AI Steps still waiting for a Result, so the preview shows the Pipeline only up to them. */
    pendingStepIds: z.array(id),
    /** The document layers and workflow layers whose picture waits for one of those steps. */
    waitingLayerIds: z.array(id),
    /** Portrait focus steps whose depth was worked out from another picture (AI tools decision 30). */
    outOfDateDepthIds: z.array(id),
    problems: z.array(ProblemSchema),
  }),
  z.strictObject({
    kind: z.literal(JobKind.Thumbnail),
    thumbnails: z.array(
      z.strictObject({
        stepId: id,
        key: z.string().min(1).nullable(),
        /** The picture is of what the step acts on, not of what it leaves. */
        before: z.literal(true).optional(),
        /** The size of the picture in its own pixels, before it was made small; there with the key. */
        size: pictureSizeSchema.optional(),
      }),
    ),
    /** The picture through each of `tileStepIds` kept as tiles, by its render key and size; one that could not be made is left out. */
    tiles: z.array(
      z.strictObject({
        stepId: id,
        key: z.string().min(1),
        size: pictureSizeSchema,
      }),
    ),
  }),
  z.strictObject({
    kind: z.literal(JobKind.WorkflowThumbnail),
    thumbnails: z.array(
      z.strictObject({ stepId: id, key: z.string().min(1).nullable() }),
    ),
    /** The picture through each of `tileNodeIds` kept as tiles, by its render key and size; one that could not be made is left out. */
    tiles: z.array(
      z.strictObject({
        stepId: id,
        key: z.string().min(1),
        size: pictureSizeSchema,
      }),
    ),
  }),
  z.strictObject({
    kind: z.literal(JobKind.WorkflowPreview),
    nodeId: id,
    /** The render and the size of the picture in its own pixels, before the preview shrank it; null when the node's steps cannot make one. */
    picture: z
      .strictObject({
        key: z.string().min(1),
        width: z.number().int().positive(),
        height: z.number().int().positive(),
      })
      .nullable(),
  }),
  z.strictObject({ kind: z.literal(JobKind.AiStep), resultId: id }),
  z.strictObject({ kind: z.literal(JobKind.Export), resultId: id }),
  z.strictObject({
    kind: z.literal(JobKind.RunItem),
    resultIds: z.array(id),
  }),
  z.strictObject({
    kind: z.literal(JobKind.PreviewCopy),
    /** The name of the copy in the render cache. */
    key: PreviewCopyKeySchema,
  }),
  z.strictObject({
    kind: z.literal(JobKind.AiMask),
    documentId: id,
    /** The revision the matte's change made. */
    revision,
  }),
  z.strictObject({
    kind: z.literal(JobKind.PortraitDepth),
    documentId: id,
    /** The revision saving the depth made. */
    revision,
  }),
  z.strictObject({
    kind: z.literal(JobKind.AiMaskPreview),
    /** The matte's render, kind `mask-preview`, and the size of the pixel layer's own pixels it covers. */
    key: z.string().min(1),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    /** Where those pixels start in the layer's own coordinates. */
    left: z.number().int(),
    top: z.number().int(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.SearchPictures),
    /** How many pictures were worked out. */
    worked: z.number().int().nonnegative(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.SearchText),
    /** The text's numbers, of unit length. */
    numbers: z.array(z.number()).min(1),
  }),
  z.strictObject({
    kind: z.literal(JobKind.CaptionPictures),
    /** How many pictures were captioned, or found to have nothing to caption. */
    worked: z.number().int().nonnegative(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.ReadText),
    /** How many pictures were read, with text or without. */
    worked: z.number().int().nonnegative(),
  }),
  z.strictObject({
    kind: z.literal(JobKind.AiLayer),
    documentId: id,
    /** The revision the new layer's change made. */
    revision,
    /** The new pixel layer. */
    layerId: id,
  }),
])

export type JobResult = z.output<typeof JobResultSchema>

export type JobRecord = {
  id: string
  kind: JobKind
  ownerId: string
  pool: WorkerPool
  priority: number
  /** What fairness shares between: the Document id or the workflow run id. */
  groupKey: string
  documentId: string | null
  workflowRunId: string | null
  state: JobState
  /** 0 to 1. */
  progress: number
  /** The AI model ran on the CPU because the graphics card had too little free memory (AI tools decision 49). */
  ranOnCpu: boolean
  payload: JobPayload
  result: JobResult | null
  error: string | null
  /** The process running it, as `pid:startedAt`; null until claimed. */
  claimedBy: string | null
  cancelRequested: boolean
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

/** What the command line says after a Job whose AI model ran on the CPU (AI tools decision 49). */
export const RAN_ON_CPU_NOTICE =
  'The AI model ran on the CPU: the graphics card had too little free memory.'

export type JobOutcome =
  | { state: JobState.Done; result: JobResult }
  | { state: JobState.Failed; error: string }
  | { state: JobState.Cancelled }

export function isTerminal(state: JobState): boolean {
  return TERMINAL_STATES.includes(state)
}

/** Which Jobs may share a GPU batch: those with the same key. Jobs without one run alone. */
export function batchKeyOf(job: JobRecord): string | undefined {
  const { payload } = job
  if (payload.kind === JobKind.AiStep) return payload.batchKey
  if (payload.kind === JobKind.RunItem) return payload.batchKey
  if (payload.kind === JobKind.AiMask) return payload.batchKey
  if (payload.kind === JobKind.AiMaskPreview) return payload.batchKey
  if (payload.kind === JobKind.AiLayer) return payload.batchKey
  return undefined
}
