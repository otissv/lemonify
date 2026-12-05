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
  ShapeStrokeSchema,
  shapeStroke,
} from '../../../src/features/painting/shape-strokes.ts'
import type { ShapeStroke } from '../../../src/features/painting/shape-strokes.ts'
import {
  CloneStrokeSchema,
  EraserStrokeSchema,
  FillStrokeSchema,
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
  FillStrokeSchema.extend(optionalParts),
])
type GivenStroke = z.output<typeof GivenStrokeSchema>

/** One item or a list of them, taken as a list, so a mistake in a single one is reported at its field. */
function oneOrMany<T extends z.ZodType>(
  item: T,
  none: string,
): z.ZodPreprocess<z.ZodArray<T>, unknown> {
  return z.preprocess(
    (value) => (Array.isArray(value) ? value : [value]),
    z.array(item).min(1, none),
  )
}

const StrokesSchema = oneOrMany(GivenStrokeSchema, 'Give at least one stroke.')

/** The image layer `stepId` of the document, refusing any other step. */
const ShapesSchema = oneOrMany(ShapeStrokeSchema, 'Give at least one shape.')

const BOTH = 'Give --strokes or --shape, not both.'
const NEITHER = 'Give --strokes or --shape.'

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

/** The strokes the options give, each with its id and the clip it is cut to: those given as strokes, or those the shapes make (decision 3 of the agent painting to-do). */
function strokesOf(
  options: {
    strokes?: ReadonlyArray<GivenStroke> | undefined
    shape?: ReadonlyArray<ShapeStroke> | undefined
  },
  clip: Stroke['clip'],
): Stroke[] {
  const made: Stroke[] = []
  if (options.strokes !== undefined) {
    for (const given of options.strokes) made.push(completed(given, clip))
  }
  if (options.shape !== undefined) {
    for (const given of options.shape)
      made.push(shapeStroke(given, clip, randomUUID()))
  }
  return made
}

export const documentStepPaintCommand = defineAppCommand({
  name: 'document step paint',
  summary:
    "Paint, erase, smudge, clone, heal or fill strokes or shapes on an image layer's painting",
  synopsis:
    '<documentId> <stepId> (--strokes <json> | --shape <json>) [--preview <path>]',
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
A fill covers a closed outline with one colour, by the non-zero rule:
  {"tool": "fill", "colour": "#ff8000", "opacity": 100, "outline": [[x, y], ...]}
with opacity 1 to 100 and 3 to 4096 corners.
Points and corners are in the layer's own coordinates, which are the canvas's
while the layer is at scale 100, unturned and not moved (see 'document step
coordinates'); pressure is 0 to 1.
A stroke may also give "id" (a UUID) and "clip" (four [x, y] corners it is cut
to); left out, a new id is made and the stroke is cut to the canvas as the
layer is placed now. Every stroke is checked before any is painted.

--shape takes a stroke with a "shape" in place of its points or outline, and
makes the stroke from it as the website's Shape tool does:
  {"tool": "paint", "colour": "#ff8000", "brush": {...}, "shape": {...}}
draws the shape's outline with any brush tool (paint, eraser, smudge, clone,
heal, with that tool's own settings), and
  {"tool": "fill", "colour": "#ff8000", "opacity": 100, "shape": {...}}
fills a closed one. A shape, in the layer's own coordinates, is one of
  {"kind": "line", "from": [x, y], "to": [x, y]}
  {"kind": "polyline", "points": [[x, y], ...], "closed": false}
  {"kind": "rectangle", "from": [x, y], "to": [x, y]}       (opposite corners)
  {"kind": "ellipse", "centre": [x, y], "radii": [across, down]}
  {"kind": "curve", "from": [x, y], "control1": [x, y], "control2": [x, y], "to": [x, y]}
A rectangle, an ellipse or a closed polyline can be filled.

Options:
  --strokes <json>     One stroke or a list of them (JSON: inline, @file.json, or - for stdin)
  --shape <json>       One shape stroke or a list of them (JSON, as --strokes)
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    strokes: StrokesSchema.optional(),
    shape: ShapesSchema.optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: {
    strokes: { type: 'string', json: true },
    shape: { type: 'string', json: true },
    ...PREVIEW_FLAGS,
  },
  run(context) {
    const { options } = context
    if (options.strokes !== undefined && options.shape !== undefined) {
      throw new ValidationError(BOTH)
    }
    if (options.strokes === undefined && options.shape === undefined) {
      throw new ValidationError(NEITHER)
    }
    return withPreview(context, async () => {
      const { app, actor } = context
      let document = await app.documents.get(actor, options.documentId)
      const layer = imageLayer(document, options.stepId)
      for (const stroke of strokesOf(options, clipNow(document, layer))) {
        document = await app.documents.change(
          actor,
          options.documentId,
          document.revision,
          { type: 'add-stroke', stepId: layer.id, stroke },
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
