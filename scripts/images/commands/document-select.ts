import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import {
  SELECTION_SHAPE_MODES,
  SelectionEditError,
  canvasShape,
  editedSelection,
} from '../../../src/features/painting/selection.ts'
import type {
  SelectionEdit,
  SelectionShape,
} from '../../../src/features/painting/selection.ts'
import { FULL_STRENGTH } from '../../../src/features/painting/selection-modes.ts'
import { MAX_BUCKET_TOLERANCE } from '../../../src/features/painting/stroke.ts'
import type { DocumentView } from '../../../src/features/documents/document.ts'
import type { App } from '../../../src/server/composition.ts'
import type { Actor } from '../../../src/server/domain/actor.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { PERCENT } from '../../../src/lib/numbers.ts'
import {
  DEFAULT_FUZZINESS,
  MAX_FUZZINESS,
  MAX_RANGE_COLOURS,
} from '../../../src/features/masks/colour-range.ts'
import {
  QuickMaskError,
  quickMaskOf,
  quickMaskSelection,
  withQuickMaskPart,
  withQuickMaskStroke,
} from '../../../src/features/masks/quick-mask.ts'
import { MaskStepSchema } from '../../../src/features/masks/mask.ts'
import type { MaskStep } from '../../../src/features/masks/mask.ts'
import type { Selection } from '../../../src/features/painting/selection.ts'
import {
  PaintStrokeSchema,
  StrokeClipSchema,
} from '../../../src/features/painting/stroke.ts'
import type {
  AppliedMask,
  Stroke,
} from '../../../src/features/painting/stroke.ts'
import { defineAppCommand } from '../app-command.ts'
import { ColoursFlagSchema } from './document-step-mask-colour-range.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'
import { clipNow, pixelLayer } from './document-step-paint.ts'

const DEFAULT_WAND_TOLERANCE = 32

/** Numbers given as one flag, separated by commas: `count` of them. */
function numbers(count: number, names: string) {
  return z.string().transform((text, context) => {
    const parts = text.split(',').map((part) => Number(part.trim()))
    if (
      parts.length !== count ||
      parts.some((part) => !Number.isFinite(part))
    ) {
      context.addIssue({ code: 'custom', message: `Give ${names}.` })
      return z.NEVER
    }
    return parts
  })
}

const PointsSchema = z.array(z.tuple([z.number(), z.number()]))

const SHAPE_FLAGS = [
  'rectangle',
  'ellipse',
  'lasso',
  'wand',
  'colourRange',
  'all',
  'loadMask',
] as const
const ONE_SHAPE =
  'Give one of --rectangle, --ellipse, --lasso, --wand, --colour-range, --all or --load-mask.'
const NONE_ALONE = 'Give --none on its own.'
const GROW_OR_SHRINK = 'Give --grow or --shrink, not both.'
const WAND_ONLY = 'Give --tolerance and --every-similar with --wand only.'
const STRENGTH_WITH_SHAPE = 'Give --strength with a shape only.'
const RANGE_ONLY = 'Give --fuzziness with --colour-range only.'
const QUICK_MASK_ALONE = 'Give --paint or --part on their own.'

/** A brush stroke in Quick Mask as the command line takes it: the id and the clip may be left out, and are then made as the website makes them. */
const GivenStrokeSchema = PaintStrokeSchema.extend({
  id: z.uuid().optional(),
  clip: StrokeClipSchema.optional(),
})

const QuickStrokesSchema = z.preprocess(
  (value) => (Array.isArray(value) ? value : [value]),
  z.array(GivenStrokeSchema).min(1, 'Give at least one stroke.'),
)

interface SelectOptions {
  documentId: string
  stepId: string
  rectangle?: number[] | undefined
  ellipse?: number[] | undefined
  lasso?: Array<[number, number]> | undefined
  wand?: number[] | undefined
  colourRange?: string[] | undefined
  fuzziness?: number | undefined
  tolerance?: number | undefined
  everySimilar?: boolean | undefined
  all?: boolean | undefined
  loadMask?: string | undefined
  none?: boolean | undefined
  mode: (typeof SELECTION_SHAPE_MODES)[number]
  strength?: number | undefined
  paint?: z.output<typeof QuickStrokesSchema> | undefined
  part?: MaskStep | undefined
  invert?: boolean | undefined
  smooth?: number | undefined
  feather?: number | undefined
  contrast?: number | undefined
  shiftEdge?: number | undefined
  grow?: number | undefined
  shrink?: number | undefined
}

/** Whether the options change the selection besides a shape. */
function hasEdits(options: SelectOptions): boolean {
  return (
    options.invert === true ||
    options.smooth !== undefined ||
    options.feather !== undefined ||
    options.contrast !== undefined ||
    options.shiftEdge !== undefined ||
    options.grow !== undefined ||
    options.shrink !== undefined
  )
}

/** The selection after one Quick Mask edit, refused in the core's words when it cannot be made. */
function quickMasked(
  document: DocumentView,
  layerId: string,
  edit: (applied: AppliedMask) => AppliedMask,
): Selection {
  const layer = pixelLayer(document, layerId)
  try {
    const applied = quickMaskOf(
      layer.selection,
      clipNow(document, layer),
      document.pipeline.canvas,
    )
    return quickMaskSelection(edit(applied))
  } catch (error) {
    if (error instanceof QuickMaskError)
      throw new ValidationError(error.message)
    throw error
  }
}

/** Paints each stroke on the selection in Quick Mask, or adds the part, each as its own change, as the mask tools do in Quick Mask on the website. */
async function quickMaskRun(
  app: App,
  actor: Actor,
  options: SelectOptions,
): Promise<DocumentView> {
  let document = await app.documents.get(actor, options.documentId)
  const layer = pixelLayer(document, options.stepId)
  const edits: Array<(applied: AppliedMask) => AppliedMask> = []
  const { part } = options
  if (part !== undefined)
    edits.push((applied) => withQuickMaskPart(applied, part))
  for (const given of options.paint ?? []) {
    const stroke: Stroke = {
      ...given,
      id: given.id ?? randomUUID(),
      clip: given.clip ?? clipNow(document, layer),
    }
    edits.push((applied) => withQuickMaskStroke(applied, stroke))
  }
  for (const edit of edits) {
    const selection = quickMasked(document, layer.id, edit)
    document = await app.documents.change(
      actor,
      document.id,
      document.revision,
      {
        type: 'set-selection',
        stepId: layer.id,
        selection,
      },
    )
  }
  return document
}

function given(options: SelectOptions): string[] {
  const named: string[] = []
  for (const flag of SHAPE_FLAGS) {
    const value = options[flag]
    if (value !== undefined && value !== false) named.push(flag)
  }
  return named
}

/** Refuses options that cannot go together, before anything is looked up. */
function checkOptions(options: SelectOptions): void {
  const shapes = given(options)
  const quick = options.paint !== undefined || options.part !== undefined
  if (
    quick &&
    (shapes.length > 0 || options.none === true || hasEdits(options))
  )
    throw new ValidationError(QUICK_MASK_ALONE)
  if (options.paint !== undefined && options.part !== undefined)
    throw new ValidationError(QUICK_MASK_ALONE)
  const edits = shapes.length > 0 || hasEdits(options)
  if (options.none === true && edits) throw new ValidationError(NONE_ALONE)
  if (shapes.length > 1) throw new ValidationError(ONE_SHAPE)
  if (options.strength !== undefined && shapes.length === 0)
    throw new ValidationError(STRENGTH_WITH_SHAPE)
  if (options.grow !== undefined && options.shrink !== undefined)
    throw new ValidationError(GROW_OR_SHRINK)
  const wandParts =
    options.tolerance !== undefined || options.everySimilar === true
  if (wandParts && options.wand === undefined)
    throw new ValidationError(WAND_ONLY)
  if (options.fuzziness !== undefined && options.colourRange === undefined)
    throw new ValidationError(RANGE_ONLY)
}

/** The shape the options give, in the layer's own coordinates; the magic wand's area found by the core (`PaintBucketService.selectArea`). */
async function shapeOf(
  app: App,
  actor: Actor,
  document: DocumentView,
  options: SelectOptions,
): Promise<SelectionShape | undefined> {
  const layer = pixelLayer(document, options.stepId)
  const { rectangle, ellipse, lasso, wand } = options
  if (rectangle !== undefined) {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = rectangle
    return { kind: 'rectangle', from: [x1, y1], to: [x2, y2] }
  }
  if (ellipse !== undefined) {
    const [x = 0, y = 0, across = 0, down = 0] = ellipse
    return { kind: 'ellipse', centre: [x, y], radii: [across, down] }
  }
  if (lasso !== undefined) return { kind: 'lasso', points: lasso }
  const masked = options.loadMask
  if (masked !== undefined)
    return app.masks.loadedMaskShape(actor, document.id, masked, layer.id)
  if (options.all === true) return canvasShape(clipNow(document, layer))
  if (options.colourRange !== undefined)
    return app.colourRange.selectionShape(actor, document.id, layer.id, {
      colours: options.colourRange,
      fuzziness: options.fuzziness ?? DEFAULT_FUZZINESS,
    })
  if (wand === undefined) return undefined
  const [x = 0, y = 0] = wand
  const area = await app.paintBucket.selectArea(actor, document.id, layer.id, {
    at: [x, y],
    tolerance: options.tolerance ?? DEFAULT_WAND_TOLERANCE,
    contiguous: options.everySimilar !== true,
  })
  return { kind: 'area', area }
}

function growOf(options: SelectOptions): number | undefined {
  if (options.grow !== undefined) return options.grow
  return options.shrink === undefined ? undefined : -options.shrink
}

/** The edit the options make, refused in the core's words when it cannot be made. */
function edited(
  document: DocumentView,
  options: SelectOptions,
  shape: SelectionShape | undefined,
) {
  const layer = pixelLayer(document, options.stepId)
  const { smooth, feather, contrast, shiftEdge } = options
  const grow = growOf(options)
  const edit: SelectionEdit = {
    ...(shape === undefined
      ? {}
      : {
          shape: {
            mode: options.mode,
            shape,
            strength: options.strength ?? FULL_STRENGTH,
          },
        }),
    ...(options.invert === true ? { invert: true } : {}),
    ...(smooth === undefined ? {} : { smooth }),
    ...(feather === undefined ? {} : { feather }),
    ...(contrast === undefined ? {} : { contrast }),
    ...(shiftEdge === undefined ? {} : { shiftEdge }),
    ...(grow === undefined ? {} : { grow }),
  }
  try {
    return editedSelection(layer.selection, edit)
  } catch (error) {
    if (error instanceof SelectionEditError)
      throw new ValidationError(error.message)
    throw error
  }
}

export const documentSelectCommand = defineAppCommand({
  name: 'document select',
  summary: 'Select part of a pixel layer, which painting is then kept to',
  synopsis:
    '<documentId> <stepId> (--rectangle x1,y1,x2,y2 | --ellipse x,y,across,down | --lasso <json> | --wand x,y | --colour-range <#rrggbb,...> | --all | --load-mask <stepId> | --none) [--mode new|add|subtract|intersect] [--strength 0-100] [--invert] [--smooth r] [--feather r] [--contrast p] [--shift-edge p] [--grow n | --shrink n] [--preview <path>]',
  help: `Sets what is selected on a pixel layer, as the selection tools and the
Select menu on the website do (painting decisions 36, 37 and 41). Every stroke
painted after it, by 'document step paint' or on the website, changes only
the pixels the selection covers, and keeps a copy of it, so changing the
selection later leaves earlier strokes as they were. Each run is one change,
which 'document undo' takes back.

A shape, in the layer's own coordinates (see 'document step coordinates'):
  --rectangle x1,y1,x2,y2     Opposite corners
  --ellipse x,y,across,down   Its centre and radii
  --lasso <json>              A closed outline: [[x, y], ...], 3 to 4096 points
                              (inline, @file.json, or - for stdin)
  --wand x,y                  The area of similar colour around the point, found
                              from the layer's own pixels as the paint bucket finds it
    --tolerance n             How far each channel may be from the point's, 0 to
                              ${MAX_BUCKET_TOLERANCE} (default ${DEFAULT_WAND_TOLERANCE})
    --every-similar           Every similar pixel, not only those joined to the point
  --colour-range <#rrggbb,...>
                              Color Range (masks decision 13): every pixel by how
                              near it is to 1 to ${MAX_RANGE_COLOURS} colours, greys
                              included, from the layer's own pixels, kept as an
                              image in the library (colour-range.png)
    --fuzziness n             How far from them a pixel still shows, 0 to
                              ${MAX_FUZZINESS} (default ${DEFAULT_FUZZINESS})
  --all                       All of the layer over the canvas
  --load-mask <stepId>        What a step's mask shows, greys included, as Load mask
                              as selection does (masks decision 16): the layer's own
                              mask, a mask layer's, an effect step's or group's, or
                              another pixel layer's in the same picture; a mask that
                              follows another kind of layer is pinned first
--mode says how the shape joins what is selected: new (the default) selects
the shape alone; add, subtract and intersect add it, take it away, or keep
only the overlap. --strength (0 to 100, default 100) joins the shape only that
much, so 50 selects it half way (masks decision 19).

Then, in this order, on the selection:
  --invert                    Select what was not selected, over the canvas
  --smooth r                  Round off a jagged edge over about r layer pixels,
                              leaving it hard (up to 250)
  --feather r                 Soften the edge over about r layer pixels (up to 250)
  --contrast p                Sharpen a soft edge by p percent (1 to 100); 100
                              makes it hard
  --shift-edge p              Move a soft edge out by p percent, or in when below
                              0 (-100 to 100, not 0)
Smooth, feather, contrast and shift edge are Select and Mask's refinements
(masks decision 13), worked in that order.
  --grow n | --shrink n       Move the edge out or in by n whole pixels (1 to 250)
--none selects nothing, so painting reaches the whole layer again.

Quick Mask (masks decision 13), each on its own, as the mask tools do on the
website in Quick Mask: the selection becomes a mask over the layer, greys
included, which they change, and stays a selection.
  --paint <json>              Brush strokes in greys, one change each: white
                              selects, black takes away, greys select partly;
                              as 'document step paint-mask' takes them, in the
                              layer's own coordinates (inline, @file.json, or -)
  --part <json>               A part added to the end of its list, as a mask's
                              list takes it: a shape, a gradient or an image

Options:
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    rectangle: numbers(4, 'x1,y1,x2,y2').optional(),
    ellipse: numbers(4, 'x,y,across,down').optional(),
    lasso: PointsSchema.optional(),
    wand: numbers(2, 'x,y').optional(),
    colourRange: ColoursFlagSchema.optional(),
    fuzziness: z.coerce.number().int().optional(),
    tolerance: z.coerce.number().int().optional(),
    everySimilar: z.boolean().optional(),
    all: z.boolean().optional(),
    loadMask: z.string().min(1).optional(),
    none: z.boolean().optional(),
    mode: z.enum(SELECTION_SHAPE_MODES).default('new'),
    strength: z.coerce.number().min(0).max(PERCENT).optional(),
    paint: QuickStrokesSchema.optional(),
    part: z.lazy(() => MaskStepSchema).optional(),
    invert: z.boolean().optional(),
    smooth: z.coerce.number().optional(),
    feather: z.coerce.number().optional(),
    contrast: z.coerce.number().int().optional(),
    shiftEdge: z.coerce.number().int().optional(),
    grow: z.coerce.number().int().optional(),
    shrink: z.coerce.number().int().optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: {
    rectangle: { type: 'string' },
    ellipse: { type: 'string' },
    lasso: { type: 'string', json: true },
    wand: { type: 'string' },
    'colour-range': { type: 'string' },
    fuzziness: { type: 'string' },
    tolerance: { type: 'string' },
    'every-similar': { type: 'boolean' },
    all: { type: 'boolean' },
    'load-mask': { type: 'string' },
    none: { type: 'boolean' },
    mode: { type: 'string' },
    strength: { type: 'string' },
    paint: { type: 'string', json: true },
    part: { type: 'string', json: true },
    invert: { type: 'boolean' },
    smooth: { type: 'string' },
    feather: { type: 'string' },
    contrast: { type: 'string' },
    'shift-edge': { type: 'string' },
    grow: { type: 'string' },
    shrink: { type: 'string' },
    ...PREVIEW_FLAGS,
  },
  run(context) {
    const { options } = context
    checkOptions(options)
    return withPreview(context, async () => {
      const { app, actor } = context
      if (options.paint !== undefined || options.part !== undefined)
        return { document: await quickMaskRun(app, actor, options) }
      const current = await app.documents.get(actor, options.documentId)
      const layer = pixelLayer(current, options.stepId)
      const selection =
        options.none === true
          ? null
          : edited(
              current,
              options,
              await shapeOf(app, actor, current, options),
            )
      const document = await app.documents.change(
        actor,
        options.documentId,
        current.revision,
        { type: 'set-selection', stepId: layer.id, selection },
      )
      return { document }
    })
  },
})
