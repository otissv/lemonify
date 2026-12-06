import { z } from 'zod'

import type { App } from '../../src/server/composition.ts'
import type { Actor } from '../../src/server/domain/actor.ts'
import { ValidationError } from '../../src/server/errors.ts'
import { withWorkers } from './job-workers.ts'
import { DETAIL_FIELDS } from './preview-detail.ts'
import type { PreviewDetail } from './preview-detail.ts'
import { writePreview } from './preview-document.ts'
import type { PreviewPicture } from './preview-document.ts'

/** The `--preview` flag that every command that edits a document takes, with the detail it may ask for (agent painting decision 6). */
export const PREVIEW_SHAPE = {
  preview: z.string().min(1).optional(),
  previewCrop: DETAIL_FIELDS.crop,
  previewScale: DETAIL_FIELDS.scale,
  previewGrid: DETAIL_FIELDS.grid,
}
export const PREVIEW_FLAGS = {
  preview: { type: 'string' },
  'preview-crop': { type: 'string' },
  'preview-scale': { type: 'string' },
  'preview-grid': { type: 'string' },
} as const
export const PREVIEW_HELP = `  --preview <path>     Also write the picture the document now shows to this file (.webp, .png or .jpg)
  --preview-crop <x,y,w,h>
                       Only this part of the preview, in the picture's own pixels
                       (the canvas's for the whole document)
  --preview-scale <n>  Preview pixels for each of the picture's own pixels, e.g. 4
                       to look closely; each pixel is kept sharp when made bigger
  --preview-grid <n>   Draw a labelled line every n of the picture's own pixels on
                       the preview file only, to read off where things are`

type PreviewContext = {
  app: App
  actor: Actor
  options: {
    documentId?: string
    id?: string
    preview?: string | undefined
    previewCrop?: PreviewDetail['crop']
    previewScale?: number | undefined
    previewGrid?: number | undefined
  }
}

function detailOf(
  options: PreviewContext['options'],
): PreviewDetail | undefined {
  const { previewCrop: crop, previewScale: scale, previewGrid: grid } = options
  if (crop === undefined && scale === undefined && grid === undefined) {
    return undefined
  }
  return {
    ...(crop === undefined ? {} : { crop }),
    ...(scale === undefined ? {} : { scale }),
    ...(grid === undefined ? {} : { grid }),
  }
}

/**
 * Runs an edit and, when `--preview` was given, writes the picture the
 * document shows afterwards, so the effect of the edit can be seen in the same
 * command, cropped, scaled and gridded when asked. The result gains a
 * `preview` entry naming the file.
 */
export async function withPreview<T extends object>(
  { app, actor, options }: PreviewContext,
  work: () => Promise<T>,
): Promise<T & { preview?: PreviewPicture }> {
  const destination = options.preview
  const detail = detailOf(options)
  if (destination === undefined) {
    if (detail !== undefined) {
      throw new ValidationError(
        '--preview-crop, --preview-scale and --preview-grid go with --preview.',
      )
    }
    return work()
  }
  const documentId = options.documentId ?? options.id
  if (documentId === undefined) throw new Error('The edit names no document.')
  return withWorkers(app, async () => {
    const result = await work()
    const preview = await writePreview(app, actor, documentId, destination, {
      ...(detail === undefined ? {} : { detail }),
    })
    return { ...result, preview }
  })
}
