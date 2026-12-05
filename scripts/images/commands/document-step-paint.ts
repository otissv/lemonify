import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import {
  canvasClip,
  findLayerImage,
  layerFrame,
} from '../../../src/features/painting/layer-space.ts'
import type { Size } from '../../../src/features/pipeline/layer-geometry.ts'
import { ONLY_IMAGE_LAYERS_PAINT } from '../../../src/features/painting/painting.ts'
import {
  CloneStrokeSchema,
  EraserStrokeSchema,
  HealStrokeSchema,
  PaintStrokeSchema,
  SmudgeStrokeSchema,
  StrokeClipSchema,
} from '../../../src/features/painting/stroke.ts'
import type { Stroke } from '../../../src/features/painting/stroke.ts'
import type { DocumentView } from '../../../src/features/documents/document.ts'
import { layerSettingsOf } from '../../../src/features/pipeline/layer.ts'
import { isImageLayer } from '../../../src/features/pipeline/layer-kinds.ts'
import type { ImageLayerStep } from '../../../src/features/pipeline/layer-kinds.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { defineAppCommand } from '../app-command.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'
import { change, requireStep } from './document-step.ts'

const IMAGE_GONE = 'This image is no longer available.'

/** A stroke as the command line takes it: the id and the clip may be left out, and are then made as the website makes them. */
const optionalParts = {
  id: z.uuid().optional(),
  clip: StrokeClipSchema.optional(),
}
const GivenStrokeSchema = z.discriminatedUnion('tool', [
  PaintStrokeSchema.extend(optionalParts),
  EraserStrokeSchema.extend(optionalParts),
  SmudgeStrokeSchema.extend(optionalParts),
  CloneStrokeSchema.extend(optionalParts),
  HealStrokeSchema.extend(optionalParts),
])
type GivenStroke = z.output<typeof GivenStrokeSchema>

const StrokesSchema = z.union([
  GivenStrokeSchema.transform((stroke) => [stroke]),
  z.array(GivenStrokeSchema).min(1, 'Give at least one stroke.'),
])

/** The image layer `stepId` of the document, refusing any other step. */
export function imageLayer(
  current: DocumentView,
  stepId: string,
): ImageLayerStep {
  const step = requireStep(current, stepId)
  if (!isImageLayer(step)) throw new ValidationError(ONLY_IMAGE_LAYERS_PAINT)
  return step
}

/** The image an image layer is drawn from, or undefined for an empty layer; refused when its source is gone. */
export function layerImage(
  current: DocumentView,
  layer: ImageLayerStep,
): Size | undefined {
  const found = findLayerImage(current.sources, layer.sourceId)
  if (!found.found) throw new ValidationError(IMAGE_GONE)
  return found.image
}

/** The canvas's corners in the layer's coordinates, as the website cuts a stroke made now. */
function clipNow(current: DocumentView, layer: ImageLayerStep): Stroke['clip'] {
  const image = layerImage(current, layer)
  const { canvas } = current.pipeline
  return StrokeClipSchema.parse(
    canvasClip(canvas, layerFrame(canvas, image, layerSettingsOf(layer))),
  )
}

function completed(given: GivenStroke, clip: Stroke['clip']): Stroke {
  return { ...given, id: given.id ?? randomUUID(), clip: given.clip ?? clip }
}

export const documentStepPaintCommand = defineAppCommand({
  name: 'document step paint',
  summary:
    "Paint, erase, smudge, clone or heal strokes on an image layer's painting",
  synopsis: '<documentId> <stepId> --strokes <json> [--preview <path>]',
  help: `Adds strokes to an image layer's painting, in order, each as its own
change that 'document undo' takes back, as the brush on the website does. The
image itself is never changed. A stroke is
  {"tool": "paint", "colour": "#ff8000", "brush": {...}, "points": [[x, y, pressure], ...]}
or the same with "tool": "eraser" and no colour, which erases the layer's image and painting alike; the image file is kept.
The brush is {"size", "hardness", "opacity", "flow", "spacing"}: size 1 to 5000
pixels; hardness 0 to 100; opacity, flow 1 to 100; spacing 1 to 200 (% of the
size). A smudge drags the colour under its start along its path, taking only
the layer's own pixels:
  {"tool": "smudge", "strength": 50, "brush": {"size", "hardness", "spacing"}, "points": [...]}
with strength 1 to 100 (how far it drags) and no colour, opacity or flow. A
clone copies the layer's own pixels from "offset" away, under the brush, and a
heal copies the same way, then blends the copy into the pixels around the stroke
with no seam:
  {"tool": "clone", "brush": {...}, "offset": [dx, dy], "sampling": "before", "points": [...]}
or the same with "tool": "heal". The source of each point is the point plus the
offset, in the layer's coordinates; past the layer's edge it is transparent.
"sampling" is "before" (the layer as it was before the stroke) or "live" (the
layer as the stroke paints it, so the stroke can copy what it has just put down).
Points are in the layer's own coordinates, which are the canvas's while
the layer is at scale 100, unturned and not moved; pressure is 0 to 1.
A stroke may also give "id" (a UUID) and "clip" (four [x, y] corners it is cut
to); left out, a new id is made and the stroke is cut to the canvas as the
layer is placed now. Every stroke is checked before any is painted.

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
  flags: { strokes: { type: 'string', json: true }, ...PREVIEW_FLAGS },
  run(context) {
    return withPreview(context, async () => {
      const { app, actor, options } = context
      let document = await app.documents.get(actor, options.documentId)
      const layer = imageLayer(document, options.stepId)
      const clip = clipNow(document, layer)
      for (const given of options.strokes) {
        document = await app.documents.change(
          actor,
          options.documentId,
          document.revision,
          {
            type: 'add-stroke',
            stepId: layer.id,
            stroke: completed(given, clip),
          },
        )
      }
      return { document }
    })
  },
})

export const documentStepClearPaintingCommand = defineAppCommand({
  name: 'document step clear-painting',
  summary: "Take an image layer's painting away",
  synopsis: '<documentId> <stepId> [--preview <path>]',
  help: `Takes away every stroke painted on an image layer, giving back its image as
it was, as one change that 'document undo' takes back.

Options:
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: PREVIEW_FLAGS,
  run: (context) =>
    change(context, (current) => ({
      type: 'clear-painting',
      stepId: imageLayer(current, context.options.stepId).id,
    })),
})
