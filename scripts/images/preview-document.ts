import { Readable } from 'node:stream'

import { JobKind } from '../../src/server/jobs/job-types.ts'
import { RenderKind } from '../../src/server/tools/render-store.ts'
import type { App } from '../../src/server/composition.ts'
import type { Actor } from '../../src/server/domain/actor.ts'
import { ValidationError } from '../../src/server/errors.ts'
import { detailLayout } from './preview-detail.ts'
import type { PixelBox, PreviewDetail, Size } from './preview-detail.ts'
import type { Region } from './region.ts'
import sharp from 'sharp'
import { formatFor, writePicture } from './write-picture.ts'
import type { PictureFormat } from './write-picture.ts'
import { waitForJob } from './wait-for-job.ts'

export type PreviewOptions = {
  /** The image as opened, before any step, as the editor's "show original" does. */
  original?: boolean
  /** Only this part of the picture, taken before it is shrunk. */
  region?: Region
  /** Shrink the picture to this width; it is never made larger. */
  width?: number
  /** The picture this step acts on, made of the steps ahead of it, instead of the whole document. */
  beforeStepId?: string
  /** A crop, scale and grid in the picture's own pixels, to look at a detail (agent painting decision 6). */
  detail?: PreviewDetail
}

export type PreviewPicture = {
  path: string
  bytes: number
  format: PictureFormat
  original: boolean
  /** The step whose picture was written, or null for the whole document. */
  beforeStepId: string | null
  /** The picture's size in its own pixels, whatever size it was written at; null for the image as opened. */
  size: { width: number; height: number } | null
  /** The part of the picture that was written, or null for all of it. */
  region: Region | null
  /** AI steps still waiting for a result; the picture shows the pipeline only up to the first. */
  pending: string[]
  /** Steps left out of the picture, with why. */
  problems: Array<{ stepId: string; message: string }>
  /** The part of the picture written, in its own pixels, or null for all of it. */
  crop: PixelBox | null
  /** How many preview pixels each of the picture's own pixels takes, when --scale was given. */
  scale: number | null
  /** The spacing of the grid drawn on the file, in the picture's own pixels, or null for none. */
  grid: number | null
}

/** The picture the canvas shows, made by the same preview the editor asks for, with its size in its own pixels and what it leaves out. The caller must have Job workers running. */
export async function renderedPicture(
  app: App,
  actor: Actor,
  documentId: string,
  beforeStepId: string | undefined,
): Promise<{
  stream: Readable
  size: { width: number; height: number }
  pending: string[]
  problems: PreviewPicture['problems']
}> {
  const queued = await app.renders.requestPreview(
    actor,
    documentId,
    beforeStepId === undefined ? {} : { beforeStepId },
  )
  const done = await waitForJob(app, actor, queued.id)
  if (done.result?.kind !== JobKind.Preview) {
    throw new Error('The preview finished without a result.')
  }
  const opened = await app.renders.fetch(
    actor,
    documentId,
    RenderKind.Preview,
    done.result.key,
  )
  return {
    stream: opened.stream,
    size: { width: done.result.width, height: done.result.height },
    pending: done.result.pendingStepIds,
    problems: done.result.problems,
  }
}

/**
 * The size, in its own pixels, of the picture a step acts on, measured by the
 * same preview the editor's canvas uses. Undefined when that picture cannot be
 * made yet, such as after an AI step with no result. The caller must have Job
 * workers running.
 */
export async function pictureSizeBefore(
  app: App,
  actor: Actor,
  documentId: string,
  stepId: string,
): Promise<{ width: number; height: number } | undefined> {
  const queued = await app.renders.requestPreview(actor, documentId, {
    beforeStepId: stepId,
  })
  const done = await waitForJob(app, actor, queued.id)
  if (done.result?.kind !== JobKind.Preview) return undefined
  if (done.result.pendingStepIds.length > 0) return undefined
  return { width: done.result.width, height: done.result.height }
}

async function originalPicture(
  app: App,
  actor: Actor,
  documentId: string,
): Promise<Readable> {
  const document = await app.documents.get(actor, documentId)
  if (document.source === null) {
    throw new ValidationError('This document has no image.')
  }
  return (await app.sources.open(actor, document.source.id)).stream
}

/**
 * Writes the picture the canvas shows to `destination`, which is the CLI's
 * version of looking at it. The picture is made by the same preview the editor
 * asks for, so what is seen here is what the person sees on the page. The type
 * of file follows the extension. The caller must have Job workers running.
 */
export async function writePreview(
  app: App,
  actor: Actor,
  documentId: string,
  destination: string,
  options: PreviewOptions = {},
): Promise<PreviewPicture> {
  formatFor(destination)
  refuseMixedDetail(options)
  const original = options.original === true
  if (original && options.beforeStepId !== undefined) {
    throw new ValidationError(
      'The image as opened has no steps; leave out the step or the original.',
    )
  }
  const picture = original
    ? {
        stream: await originalPicture(app, actor, documentId),
        size: null,
        pending: [],
        problems: [],
      }
    : await renderedPicture(app, actor, documentId, options.beforeStepId)

  const name = (await app.documents.get(actor, documentId)).name
  const { detail } = options
  const measured =
    detail === undefined
      ? { stream: picture.stream, size: picture.size }
      : await measuredPicture(picture.stream, picture.size)
  const layout =
    detail === undefined || measured.size === null
      ? undefined
      : detailLayout(measured.size, detail)
  const written = await writePicture(
    { stream: measured.stream, rendered: !original },
    destination,
    name,
    { region: options.region, width: options.width, detail: layout },
  )
  return {
    ...written,
    original,
    beforeStepId: options.beforeStepId ?? null,
    size: picture.size,
    region: options.region ?? null,
    pending: picture.pending,
    problems: picture.problems,
    crop: layout?.crop ?? null,
    scale: detail === undefined ? null : (detail.scale ?? 1),
    grid: detail?.grid ?? null,
  }
}

/** Refuses a crop with a region, and a scale with a width: two ways of asking for the same thing. */
function refuseMixedDetail(options: PreviewOptions): void {
  const { detail } = options
  if (detail?.crop !== undefined && options.region !== undefined) {
    throw new ValidationError('Give --crop or --region, not both.')
  }
  if (detail?.scale !== undefined && options.width !== undefined) {
    throw new ValidationError('Give --scale or --width, not both.')
  }
}

/** The picture with its own size: the render's, or, for the image as opened, read from the image. */
async function measuredPicture(
  stream: Readable,
  size: Size | null,
): Promise<{ stream: Readable; size: Size }> {
  if (size !== null) return { stream, size }
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(Buffer.from(chunk))
  const bytes = Buffer.concat(chunks)
  const { width, height } = await sharp(bytes).metadata()
  if (width === undefined || height === undefined) {
    throw new Error('The image has no size to look at a detail of.')
  }
  return { stream: Readable.from(bytes), size: { width, height } }
}
