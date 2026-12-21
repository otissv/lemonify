import sharp from 'sharp'

import { formatHex } from '../../src/features/colour/colour-value.ts'
import {
  canvasPointProblem,
  canvasShare,
  pixelAt,
  shownColour,
} from '../../src/features/colour/shown-colour.ts'
import type { Share } from '../../src/features/colour/shown-colour.ts'
import type { App } from '../../src/server/composition.ts'
import type { Actor } from '../../src/server/domain/actor.ts'
import { ValidationError } from '../../src/server/errors.ts'
import { renderedPicture } from './preview-document.ts'
import type { PreviewPicture } from './preview-document.ts'

const RGBA = 4
const SHAPE = 'Give two numbers: x,y, in canvas pixels.'

export type SampledColour = {
  at: Share
  canvas: { width: number; height: number }
  /** The colour shown there as #rrggbb, opaque; null where the picture is transparent. */
  colour: string | null
  /** AI steps still waiting for a result; the picture shows the pipeline only up to the first. */
  pending: string[]
  /** Steps left out of the picture, with why. */
  problems: PreviewPicture['problems']
}

/** A point given as `x,y` in canvas pixels. */
export function parsePoint(text: string): Share {
  const parts = text.split(',').map((part) => part.trim())
  if (parts.length !== 2 || parts.some((part) => part === '')) {
    throw new ValidationError(SHAPE)
  }
  const [x = Number.NaN, y = Number.NaN] = parts.map(Number)
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new ValidationError(SHAPE)
  }
  return { x, y }
}

/** The RGBA of one pixel of an encoded picture. */
async function pixelOf(
  stream: NodeJS.ReadableStream,
  share: Share,
): Promise<readonly [number, number, number, number]> {
  const decoded = stream.pipe(sharp())
  const { width = 0, height = 0 } = await decoded.clone().metadata()
  const at = pixelAt(share, { width, height })
  const data = await decoded
    .extract({ left: at.x, top: at.y, width: 1, height: 1 })
    .ensureAlpha()
    .raw()
    .toBuffer()
  if (data.length < RGBA) throw new Error('The picture has no pixel there.')
  return [data[0] ?? 0, data[1] ?? 0, data[2] ?? 0, data[3] ?? 0]
}

/**
 * The colour the canvas shows at a point (agent painting decision 5): read
 * from the same preview the editor asks for, at the pixel the eyedropper reads
 * for the same point, by the same rule, so the CLI and the eyedropper give the
 * same colour. Changes nothing. The caller must have Job workers running.
 */
export async function sampleDocument(
  app: App,
  actor: Actor,
  documentId: string,
  at: Share,
): Promise<SampledColour> {
  const document = await app.documents.get(actor, documentId)
  const { width, height } = document.pipeline.canvas
  const canvas = { width, height }
  const problem = canvasPointProblem(at, canvas)
  if (problem !== undefined) throw new ValidationError(problem)
  const picture = await renderedPicture(app, actor, documentId, undefined)
  const colour = shownColour(
    await pixelOf(picture.stream, canvasShare(at, canvas)),
  )
  return {
    at,
    canvas,
    colour: colour === undefined ? null : formatHex(colour),
    pending: picture.pending,
    problems: picture.problems,
  }
}
