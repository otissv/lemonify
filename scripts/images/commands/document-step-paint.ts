import { MAX_BUCKET_RUNS } from '../../../src/features/painting/area-runs.ts'
import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import {
  canvasClip,
  findLayerImage,
  layerFrame,
} from '../../../src/features/painting/layer-space.ts'
import type { Size } from '../../../src/features/pipeline/layer-geometry.ts'
import { ONLY_PIXEL_LAYERS_PAINT } from '../../../src/features/painting/painting.ts'
import {
  ShapeStrokeSchema,
  shapeStroke,
} from '../../../src/features/painting/shape-strokes.ts'
import type { ShapeStroke } from '../../../src/features/painting/shape-strokes.ts'
import {
  BucketRequestSchema,
  ClearStrokeSchema,
  CloneStrokeSchema,
  EraserStrokeSchema,
  FillStrokeSchema,
  GradientStrokeFieldsSchema,
  HealStrokeSchema,
  PaintStrokeSchema,
  SmudgeStrokeSchema,
  StrokeClipSchema,
  withGradientEndsApart,
} from '../../../src/features/painting/stroke.ts'
import type { App } from '../../../src/server/composition.ts'
import type { Actor } from '../../../src/server/domain/actor.ts'
import type { Stroke } from '../../../src/features/painting/stroke.ts'
import type { DocumentView } from '../../../src/features/documents/document.ts'
import { layerSettingsOf } from '../../../src/features/pipeline/layer.ts'
import { isPixelLayer } from '../../../src/features/pipeline/layer-kinds.ts'
import type { PixelLayerStep } from '../../../src/features/pipeline/layer-kinds.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { strokeUnderSelection } from '../../../src/features/painting/selection-strokes.ts'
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
/** A bucket fill as the command line takes it: the click and how it picks pixels, its area found by the core (decision 40 of the painting to-do), so an area cannot be given. */
const GivenBucketSchema = z.strictObject({
  tool: z.literal('bucket'),
  ...BucketRequestSchema.extend({ id: z.uuid().optional() }).shape,
})
type GivenBucket = z.output<typeof GivenBucketSchema>

const GivenStrokeSchema = z.discriminatedUnion('tool', [
  PaintStrokeSchema.extend(optionalParts),
  EraserStrokeSchema.extend(optionalParts),
  SmudgeStrokeSchema.extend(optionalParts),
  CloneStrokeSchema.extend(optionalParts),
  HealStrokeSchema.extend(optionalParts),
  FillStrokeSchema.extend(optionalParts),
  withGradientEndsApart(GradientStrokeFieldsSchema.extend(optionalParts)),
  GivenBucketSchema,
  ClearStrokeSchema.extend(optionalParts),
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

/** The pixel layer `stepId` of the document, refusing any other step. */
const ShapesSchema = oneOrMany(ShapeStrokeSchema, 'Give at least one shape.')

const BOTH = 'Give --strokes or --shape, not both.'
const NEITHER = 'Give --strokes or --shape.'

export function pixelLayer(
  current: DocumentView,
  stepId: string,
): PixelLayerStep {
  const step = requireStep(current, stepId)
  if (!isPixelLayer(step)) throw new ValidationError(ONLY_PIXEL_LAYERS_PAINT)
  return step
}

/** The image a pixel layer is drawn from, or undefined for an empty layer; refused when its source is gone. */
export function layerImage(
  current: DocumentView,
  layer: PixelLayerStep,
): Size | undefined {
  const found = findLayerImage(current.sources, layer.sourceId)
  if (!found.found) throw new ValidationError(IMAGE_GONE)
  return found.image
}

/** The canvas's corners in the layer's coordinates, as the website cuts a stroke made now. */
export function clipNow(
  current: DocumentView,
  layer: PixelLayerStep,
): Stroke['clip'] {
  const image = layerImage(current, layer)
  const { canvas } = current.pipeline
  return StrokeClipSchema.parse(
    canvasClip(canvas, layerFrame(canvas, image, layerSettingsOf(layer))),
  )
}

/** A stroke to save, or a bucket fill whose area the core finds when its turn comes, from the layer as the strokes before it left it. */
type PlannedStroke = Stroke | GivenBucket

function completed(given: GivenStroke, clip: Stroke['clip']): PlannedStroke {
  if (given.tool === 'bucket') return given
  return { ...given, id: given.id ?? randomUUID(), clip: given.clip ?? clip }
}

/** The stroke to save for a planned one: a bucket fill made by the core (`PaintBucketService`), any other as it is. */
async function savedStrokeOf(
  app: App,
  actor: Actor,
  target: { documentId: string; stepId: string },
  planned: PlannedStroke,
): Promise<Stroke> {
  if (planned.tool !== 'bucket') return planned
  const { tool: _bucket, id, ...request } = planned
  return app.paintBucket.stroke(actor, target.documentId, target.stepId, {
    ...request,
    id: id ?? randomUUID(),
  })
}

/** The strokes the options give, each with its id and the clip it is cut to: those given as strokes, or those the shapes make (decision 3 of the agent painting to-do). */
function strokesOf(
  options: {
    strokes?: ReadonlyArray<GivenStroke> | undefined
    shape?: ReadonlyArray<ShapeStroke> | undefined
  },
  clip: Stroke['clip'],
): PlannedStroke[] {
  const made: PlannedStroke[] = []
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
    "Paint, erase, smudge, clone, heal, fill, blend gradients or use the paint bucket on a pixel layer's painting",
  synopsis:
    '<documentId> <stepId> (--strokes <json> | --shape <json>) [--preview <path>]',
  help: `Adds strokes to a pixel layer's painting, in order, each as its own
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
A gradient blends between colour stops over the whole part of the layer on the
canvas, keeping the end colours past either end:
  {"tool": "gradient", "type": "linear", "from": [x, y], "to": [x, y],
   "stops": [{"colour": "#000000", "at": 0}, {"colour": "#ffffff", "at": 100}], "opacity": 100}
"type" is "linear" (along the line from "from" to "to") or "radial" (outwards
from "from" to as far as "to"); 2 to 16 stops, each "at" 0 to 100, in order.
The paint bucket fills the area of similar colour around a point:
  {"tool": "bucket", "colour": "#ff8000", "opacity": 100, "at": [x, y], "tolerance": 32, "contiguous": true}
A pixel is filled when every channel (red, green, blue, alpha) is within
"tolerance" (0 to 255) of the pixel at "at"; "contiguous" fills only pixels
joined to it, false fills every similar pixel on the canvas. The area is found
from the layer's own pixels, image and painting, as the strokes before it in
the list leave them, and saved with the stroke; a bucket takes no "area" or
"clip". An area of more than ${MAX_BUCKET_RUNS.toLocaleString('en')} runs is refused: raise the tolerance.
A clear takes the layer's image and painting away inside its selection, as
Delete does on the website:
  {"tool": "clear"}
It is refused when nothing is selected on the layer (see 'document select').
Every stroke is made under the layer's selection when there is one: it
changes only the pixels the selection covers, and keeps a copy of it.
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
      const layer = pixelLayer(document, options.stepId)
      const target = { documentId: options.documentId, stepId: layer.id }
      for (const planned of strokesOf(options, clipNow(document, layer))) {
        const stroke = strokeUnderSelection(
          await savedStrokeOf(app, actor, target, planned),
          pixelLayer(document, layer.id),
        )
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
  summary: "Take a pixel layer's painting away",
  synopsis: '<documentId> <stepId> [--preview <path>]',
  help: `Takes away every stroke painted on a pixel layer, giving back its image as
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
      stepId: pixelLayer(current, context.options.stepId).id,
    })),
})
