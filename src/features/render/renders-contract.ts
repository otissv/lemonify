import { z } from 'zod'

import {
  describedInput,
  describedOutput,
  idParams,
} from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { fileAnswerSchema } from '@/features/api/file-body'
import { jobViewSchema } from '@/features/jobs/job-view'
import {
  clearedResultsSchema,
  exportRequestSchema,
  previewRequestSchema,
  thumbnailsRequestSchema,
  workflowPreviewRequestSchema,
  workflowThumbnailsRequestSchema,
  workflowTilesRequestSchema,
} from '@/features/render/render-requests'
import { PyramidInfoSchema } from '@/lib/images/tile-pyramid'

const RENDERS = { inputStructure: 'detailed', tags: ['Pictures'] } as const
/** What a request that is worked on in the background answers with. */
const QUEUED = { ...RENDERS, method: 'POST', successStatus: 202 } as const
const PICTURE = { ...RENDERS, method: 'GET', kind: 'picture' } as const
const QUEUED_CODES = ['invalid_input', 'not_found', 'limit_reached'] as const
const FOLLOW =
  'The answer is a job. When it is done, its result names the picture by its key.'
const job = describedOutput(jobViewSchema)
const renderParams = z.object({
  id: z.string(),
  kind: z.string(),
  key: z.string(),
})
const pictureParams = z.object({ id: z.string(), key: z.string() })
const tileParams = pictureParams.extend({ tile: z.string() })
const TILE_NAME =
  'Name the tile level_column_row, such as 0_0_0: level 0 is full size, and each level after it half as large.'

/** The pictures of a document, which jobs draw and the page shows. */
export const rendersContract = {
  preview: endpoint(
    {
      ...QUEUED,
      path: '/documents/{id}/previews',
      isRead: true,
      summary: 'Draws a document, whole or as far as one step',
      description: `${FOLLOW} A newer request for the same document replaces one that is still waiting.`,
      kind: 'queue',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(previewRequestSchema.optional()),
      }),
    )
    .output(job),
  pictureTiles: endpoint(
    {
      ...QUEUED,
      path: '/documents/{id}/picture-tiles',
      isRead: true,
      summary: 'Draws a document at full size, kept as tiles',
      description: FOLLOW,
      kind: 'queue',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(previewRequestSchema.optional()),
      }),
    )
    .output(job),
  thumbnails: endpoint(
    {
      ...QUEUED,
      path: '/documents/{id}/thumbnails',
      isRead: true,
      summary: 'Draws the small pictures of a document’s steps',
      description: FOLLOW,
      kind: 'queue',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(thumbnailsRequestSchema.optional()),
      }),
    )
    .output(job),
  export: endpoint(
    {
      ...QUEUED,
      path: '/documents/{id}/exports',
      summary: 'Makes the finished image of a document',
      description:
        'The answer is a job. When it is done, its result names the finished image, which is read at /results/{id}/file. Every AI step must have run.',
      kind: 'queue',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({ params: idParams, body: describedInput(exportRequestSchema) }),
    )
    .output(job),
  clearUnused: endpoint(
    {
      ...RENDERS,
      method: 'DELETE',
      path: '/documents/{id}/unused-results',
      summary: 'Deletes the AI results a document no longer uses',
      description:
        'Exports are kept. An undo that brings a step back needs the step run again.',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(clearedResultsSchema),
  render: endpoint(
    {
      ...PICTURE,
      path: '/documents/{id}/renders/{kind}/{key}',
      summary: 'A picture a job drew of a document',
    },
    ['not_found'],
  )
    .input(z.object({ params: renderParams }))
    .output(fileAnswerSchema),
  picture: endpoint(
    {
      ...PICTURE,
      path: '/documents/{id}/pictures/{key}',
      summary: 'The size of a full-size picture of a document',
      isImmutable: true,
    },
    ['not_found'],
  )
    .input(z.object({ params: pictureParams }))
    .output(PyramidInfoSchema),
  tile: endpoint(
    {
      ...PICTURE,
      path: '/documents/{id}/pictures/{key}/tiles/{tile}',
      summary: 'One tile of a full-size picture of a document',
      description: TILE_NAME,
    },
    ['not_found'],
  )
    .input(z.object({ params: tileParams }))
    .output(fileAnswerSchema),
}

/** The pictures of a workflow's diagram. */
export const workflowRendersContract = {
  preview: endpoint(
    {
      ...QUEUED,
      path: '/workflows/{id}/previews',
      isRead: true,
      summary: 'Draws the picture of one node of a workflow',
      description: FOLLOW,
      kind: 'queue',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(workflowPreviewRequestSchema),
      }),
    )
    .output(job),
  pictureTiles: endpoint(
    {
      ...QUEUED,
      path: '/workflows/{id}/picture-tiles',
      isRead: true,
      summary: 'Draws a node of a workflow at full size, kept as tiles',
      description: FOLLOW,
      kind: 'queue',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(workflowTilesRequestSchema),
      }),
    )
    .output(job),
  thumbnails: endpoint(
    {
      ...QUEUED,
      path: '/workflows/{id}/thumbnails',
      isRead: true,
      summary: 'Draws the small pictures under a workflow’s nodes',
      description: FOLLOW,
      kind: 'queue',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: idParams,
        body: describedInput(workflowThumbnailsRequestSchema.optional()),
      }),
    )
    .output(job),
  render: endpoint(
    {
      ...PICTURE,
      path: '/workflows/{id}/renders/{kind}/{key}',
      summary: 'A picture a job drew of a workflow',
    },
    ['not_found'],
  )
    .input(z.object({ params: renderParams }))
    .output(fileAnswerSchema),
  picture: endpoint(
    {
      ...PICTURE,
      path: '/workflows/{id}/pictures/{key}',
      summary: 'The size of a full-size picture of a workflow',
      isImmutable: true,
    },
    ['not_found'],
  )
    .input(z.object({ params: pictureParams }))
    .output(PyramidInfoSchema),
  tile: endpoint(
    {
      ...PICTURE,
      path: '/workflows/{id}/pictures/{key}/tiles/{tile}',
      summary: 'One tile of a full-size picture of a workflow',
      description: TILE_NAME,
    },
    ['not_found'],
  )
    .input(z.object({ params: tileParams }))
    .output(fileAnswerSchema),
}

const COPY =
  'Made when it is first asked for, which can take a while; unavailable means that it is not ready yet.'
const keyParams = z.object({ key: z.string() })

/** The copies the browser draws from, kept as tiles without loss. */
export const previewCopiesContract = {
  image: endpoint(
    {
      ...PICTURE,
      path: '/preview-copies/images/{id}',
      summary: 'The size of the copy of an image that a browser draws from',
      description: COPY,
      isImmutable: true,
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(PyramidInfoSchema),
  imageTile: endpoint(
    {
      ...PICTURE,
      path: '/preview-copies/images/{id}/tiles/{tile}',
      summary: 'One tile of the copy of an image',
      description: TILE_NAME,
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams.extend({ tile: z.string() }) }))
    .output(fileAnswerSchema),
  result: endpoint(
    {
      ...PICTURE,
      path: '/preview-copies/ai-results/{key}',
      summary: 'The size of the copy of an AI result, by the result’s key',
      description: COPY,
      isImmutable: true,
    },
    ['not_found'],
  )
    .input(z.object({ params: keyParams }))
    .output(PyramidInfoSchema),
  resultTile: endpoint(
    {
      ...PICTURE,
      path: '/preview-copies/ai-results/{key}/tiles/{tile}',
      summary: 'One tile of the copy of an AI result',
      description: TILE_NAME,
    },
    ['not_found'],
  )
    .input(z.object({ params: keyParams.extend({ tile: z.string() }) }))
    .output(fileAnswerSchema),
}
