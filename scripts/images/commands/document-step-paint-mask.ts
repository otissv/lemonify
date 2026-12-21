import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { maskAndSpace } from '../../../src/features/masks/loaded-mask-shape.ts'
import {
  MASK_BLACK,
  MASK_WHITE,
} from '../../../src/features/masks/mask-painting.ts'
import {
  PaintStrokeSchema,
  StrokeClipSchema,
} from '../../../src/features/painting/stroke.ts'
import type { Stroke } from '../../../src/features/painting/stroke.ts'
import type { DocumentView } from '../../../src/features/documents/document.ts'
import { InvalidChangeError } from '../../../src/features/pipeline/document-change.ts'
import { PipelineStepKind } from '../../../src/features/pipeline/pipeline.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { defineAppCommand } from '../app-command.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'
import { requireStep } from './document-step.ts'
import { clipNow } from './document-step-paint.ts'

/** A brush stroke on a mask as the command line takes it: the id and the clip may be left out, and are then made as the website makes them. */
const GivenMaskStrokeSchema = PaintStrokeSchema.extend({
  id: z.uuid().optional(),
  clip: StrokeClipSchema.optional(),
})

const StrokesSchema = z.preprocess(
  (value) => (Array.isArray(value) ? value : [value]),
  z.array(GivenMaskStrokeSchema).min(1, 'Give at least one stroke.'),
)

/** The corners of the mask's space over the canvas, as the website cuts a stroke on it made now: the canvas, or for a layer's own mask the canvas in the layer's coordinates. */
function maskClip(current: DocumentView, stepId: string): Stroke['clip'] {
  const step = requireStep(current, stepId)
  if (step.kind !== PipelineStepKind.MaskLayer && step.mask === undefined)
    return canvasClip(current)
  try {
    const { space } = maskAndSpace(step)
    if (space.kind === 'layer') return clipNow(current, space.layer)
  } catch (error) {
    if (error instanceof InvalidChangeError)
      throw new ValidationError(error.message)
    throw error
  }
  return canvasClip(current)
}

/** The canvas's corners: the clip of a stroke on a mask over the canvas. */
function canvasClip(current: DocumentView): Stroke['clip'] {
  const { width, height } = current.pipeline.canvas
  return [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ]
}

export const documentStepPaintMaskCommand = defineAppCommand({
  name: 'document step paint-mask',
  summary: "Paint a step's mask, or a mask layer's, with the brush in greys",
  synopsis: '<documentId> <stepId> --strokes <json> [--preview <path>]',
  help: `Paints brush strokes on a step's own mask, or on a mask layer, in order,
each as its own change that 'document undo' takes back, as the brush does on
the website once the mask is clicked in the sidebar (masks decisions 6 and 10,
painting decision 26). Black (${MASK_BLACK}) hides, white (${MASK_WHITE}) shows
and any grey between shows partly; the website's eraser paints the background
colour, white to start with. A stroke is
  {"tool": "paint", "colour": "#000000", "brush": {...}, "points": [[x, y, pressure], ...]}
with the brush as 'document step paint' takes it. The colour must be a grey,
its red, green and blue the same. Strokes are kept in the mask's stroke log,
with no limit on how many but the owner's stroke storage; the mask's painting
is laid after its other steps the first time it is painted, and it can be
moved or removed like any of them with 'document step set --mask'.

Points are in the mask's own coordinates: the canvas's for a mask layer, a
pinned mask and the mask of a step that is not a layer, and the layer's own
for a layer's mask that follows it (see 'document step coordinates'). A mask
that follows an embedded document, document or workflow layer is pinned
first. A stroke may give "id" and "clip" as 'document step paint' explains;
left out, they are made as the website makes them. No selection limits a
stroke on a mask.

Options:
  --strokes <json>     One stroke or a list of them (JSON: inline, @file.json, or - for stdin)
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    strokes: StrokesSchema,
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: {
    strokes: { type: 'string', json: true },
    ...PREVIEW_FLAGS,
  },
  run(context) {
    const { options } = context
    return withPreview(context, async () => {
      const { app, actor } = context
      let document = await app.documents.get(actor, options.documentId)
      const step = requireStep(document, options.stepId)
      const clip = maskClip(document, step.id)
      for (const given of options.strokes) {
        const stroke: Stroke = {
          ...given,
          id: given.id ?? randomUUID(),
          clip: given.clip ?? clip,
        }
        document = await app.documents.change(
          actor,
          options.documentId,
          document.revision,
          { type: 'add-mask-stroke', stepId: step.id, stroke },
        )
      }
      return { document }
    })
  },
})
