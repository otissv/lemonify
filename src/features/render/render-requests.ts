import { z } from 'zod'

import { ExportSettingsSchema } from '@/features/export/export-settings'

const MAX_STEPS_ASKED = 1000
const id = z.string().min(1)
const ids = z.array(id).max(MAX_STEPS_ASKED)

/** The picture of a document, whole or as far as one step. */
export const previewRequestSchema = z
  .strictObject({
    /** The picture this step acts on. */
    beforeStepId: id.optional(),
    /** The picture this step leaves, with the steps after it left out. */
    throughStepId: id.optional(),
  })
  .refine(
    ({ beforeStepId, throughStepId }) =>
      beforeStepId === undefined || throughStepId === undefined,
    {
      message: 'Ask for the picture before a step or through it, not both.',
      path: ['throughStepId'],
    },
  )

/** The small pictures of a document's steps. */
export const thumbnailsRequestSchema = z.strictObject({
  /** The steps to show the picture after; every step when left out. */
  stepIds: ids.optional(),
  /** The steps to show the picture before, too. */
  beforeStepIds: ids.optional(),
  /** Steps whose picture through them is kept at full size as tiles, too. */
  tileStepIds: ids.optional(),
})

/** The input image drawn in a workflow's input layer; the last added when left out. */
const sourceId = id.optional()

export const workflowPreviewRequestSchema = z.strictObject({
  nodeId: id,
  sourceId,
})

export const workflowTilesRequestSchema = z.strictObject({
  throughStepId: id,
  sourceId,
})

/** The small pictures under a workflow's nodes. */
export const workflowThumbnailsRequestSchema = z.strictObject({
  /** The nodes to show; every node when left out. */
  nodeIds: ids.optional(),
  /** Nodes whose picture is kept at full size as tiles, too. */
  tileNodeIds: ids.optional(),
  sourceId,
})

export const exportRequestSchema = z.strictObject({
  settings: ExportSettingsSchema,
  /** Resizes the image to this width, in pixels. */
  width: z.number().int().positive().optional(),
})

/** How many results nothing used any more were deleted. */
export const clearedResultsSchema = z.object({ removed: z.number() })
export type ClearedResults = z.infer<typeof clearedResultsSchema>

export type PreviewRequest = z.input<typeof previewRequestSchema>
export type ThumbnailsRequest = z.input<typeof thumbnailsRequestSchema>
export type WorkflowPreviewRequest = z.input<
  typeof workflowPreviewRequestSchema
>
export type WorkflowTilesRequest = z.input<typeof workflowTilesRequestSchema>
export type WorkflowThumbnailsRequest = z.input<
  typeof workflowThumbnailsRequestSchema
>
export type ExportRequest = z.input<typeof exportRequestSchema>
