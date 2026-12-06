import { z } from 'zod'

import { BucketAreaSchema } from '@/features/painting/area-runs'
import {
  MAX_SELECTION_RADIUS,
  FULL_STRENGTH,
  SELECTION_MODES,
  StrengthSchema,
} from '@/features/painting/selection-modes'
import { AppliedMaskSchema } from '@/features/painting/stroke'
import {
  MAX_FILL_CORNERS,
  MAX_STROKE_COORDINATE,
  PlaceSchema,
} from '@/features/painting/stroke-limits'

/** The most steps one selection may have; a new selection starts the list again. */
export const MAX_SELECTION_STEPS = 64
export {
  MAX_SELECTION_RADIUS,
  SELECTION_MODES,
} from '@/features/painting/selection-modes'
export type { SelectionMode } from '@/features/painting/selection-modes'

const RectangleSchema = z
  .strictObject({
    kind: z.literal('rectangle'),
    from: PlaceSchema,
    to: PlaceSchema,
  })
  .refine(
    (shape) => shape.from[0] !== shape.to[0] && shape.from[1] !== shape.to[1],
    {
      message: 'A rectangle needs a width and a height.',
    },
  )

const radius = z.number().positive().max(MAX_STROKE_COORDINATE)

/** A shape a selection is made of, in the layer's own coordinates: a rectangle between opposite corners, an ellipse, a lasso's closed outline, or an area of pixels the magic wand found. */
export const SelectionShapeSchema = z.discriminatedUnion('kind', [
  RectangleSchema,
  z.strictObject({
    kind: z.literal('ellipse'),
    centre: PlaceSchema,
    radii: z.tuple([radius, radius]),
  }),
  z.strictObject({
    kind: z.literal('lasso'),
    points: z
      .array(PlaceSchema)
      .min(3, 'A lasso needs at least three points.')
      .max(
        MAX_FILL_CORNERS,
        `A lasso can have at most ${MAX_FILL_CORNERS.toLocaleString('en')} points.`,
      ),
  }),
  z.strictObject({ kind: z.literal('area'), area: BucketAreaSchema }),
  z.strictObject({
    kind: z.literal('mask'),
    get mask() {
      return AppliedMaskSchema
    },
  }),
])
export type SelectionShape = z.output<typeof SelectionShapeSchema>

/** One step of making a selection. */
export const SelectionStepSchema = z.discriminatedUnion('op', [
  z.strictObject({
    op: z.literal('shape'),
    mode: z.enum(SELECTION_MODES),
    strength: StrengthSchema,
    shape: SelectionShapeSchema,
  }),
  /** Selects what was not selected, on the part of the layer over the canvas. */
  z.strictObject({ op: z.literal('invert') }),
  /** Softens the edge over about this many layer pixels each way. */
  z.strictObject({
    op: z.literal('feather'),
    radius: z.number().positive().max(MAX_SELECTION_RADIUS),
  }),
  /** Moves the edge out by this many whole layer pixels, or in when less than 0. */
  z.strictObject({
    op: z.literal('grow'),
    by: z
      .number()
      .int()
      .min(-MAX_SELECTION_RADIUS)
      .max(MAX_SELECTION_RADIUS)
      .refine((by) => by !== 0, 'Grow or shrink by at least one pixel.'),
  }),
])
export type SelectionStep = z.output<typeof SelectionStepSchema>

/**
 * What is selected on a pixel layer (decisions 36 and 41 of the painting
 * to-do): the steps that made it, in order, kept in the layer's own
 * coordinates, so a selection moves, scales and turns with its layer. The
 * server and both browser engines work out how much it covers each pixel
 * with the same code (`selection-coverage.ts`).
 */
export const SelectionSchema = z.strictObject({
  steps: z
    .array(SelectionStepSchema)
    .max(
      MAX_SELECTION_STEPS,
      `A selection can have at most ${MAX_SELECTION_STEPS} steps.`,
    )
    .refine(
      (steps) => steps[0]?.op === 'shape',
      'A selection starts with a shape.',
    ),
})
export type Selection = z.output<typeof SelectionSchema>

/** What is wrong with a selection, starting with the field it is in, or undefined when it can be saved. */
export function selectionProblem(candidate: unknown): string | undefined {
  const checked = SelectionSchema.safeParse(candidate)
  if (checked.success) return undefined
  const issue = checked.error.issues[0]
  if (issue === undefined) return 'That selection is not valid.'
  const field = issue.path.length === 0 ? 'selection' : issue.path.join('.')
  return `${field}: ${issue.message}`
}

/** A selection of one shape, as a new selection starts. */
export function selectionOf(
  shape: SelectionShape,
  strength: number = FULL_STRENGTH,
): Selection {
  return { steps: [{ op: 'shape', mode: 'add', strength, shape }] }
}

/** An edit to a selection that cannot be made: nothing to change, or past the limits. */
export class SelectionEditError extends Error {
  override readonly name = 'SelectionEditError'
}

/** How a new shape joins what is selected: `new` starts again from it. */
export const SELECTION_SHAPE_MODES = ['new', ...SELECTION_MODES] as const
export type SelectionShapeMode = (typeof SELECTION_SHAPE_MODES)[number]

/** One edit to a selection, as the website's tools and Select menu and the `document select` command make it: a shape, then any of invert, feather and grow (shrink below 0), in that order. */
export interface SelectionEdit {
  /** A shape, how it joins what is selected, and how strongly (masks decision 19). */
  shape?: { mode: SelectionShapeMode; shape: SelectionShape; strength: number }
  invert?: boolean
  feather?: number
  grow?: number
}

const NOTHING_SELECTED = 'Select an area first.'

function withStep(
  selection: Selection | undefined,
  step: SelectionStep,
): Selection {
  if (selection === undefined) throw new SelectionEditError(NOTHING_SELECTED)
  return { steps: [...selection.steps, step] }
}

function withShape(
  selection: Selection | undefined,
  { mode, shape, strength }: NonNullable<SelectionEdit['shape']>,
): Selection {
  if (mode === 'new') return selectionOf(shape, strength)
  if (selection === undefined && mode === 'add')
    return selectionOf(shape, strength)
  return withStep(selection, { op: 'shape', mode, strength, shape })
}

/**
 * The selection after an edit (decisions 37 and 41 of the painting to-do),
 * checked as it is saved. Refused when it changes nothing, when it changes
 * a selection there is not (a shape taken from or overlapping nothing
 * included), or when it goes past the limits, naming the field.
 */
export function editedSelection(
  selection: Selection | undefined,
  edit: SelectionEdit,
): Selection {
  const { shape, invert = false, feather, grow } = edit
  if (
    shape === undefined &&
    !invert &&
    feather === undefined &&
    grow === undefined
  )
    throw new SelectionEditError(
      'Give a shape, or invert, feather, grow or shrink the selection.',
    )
  let next = shape === undefined ? selection : withShape(selection, shape)
  if (invert) next = withStep(next, { op: 'invert' })
  if (feather !== undefined)
    next = withStep(next, { op: 'feather', radius: feather })
  if (grow !== undefined) next = withStep(next, { op: 'grow', by: grow })
  const problem = selectionProblem(next)
  if (problem !== undefined || next === undefined)
    throw new SelectionEditError(problem ?? NOTHING_SELECTED)
  return next
}

/** All of the layer over the canvas: the clip's outline as a lasso, which turns with the layer. */
export function canvasShape(
  clip: ReadonlyArray<readonly [number, number]>,
): SelectionShape {
  const points: Array<[number, number]> = []
  for (const [x, y] of clip) points.push([x, y])
  return { kind: 'lasso', points }
}

/** A new selection of all of the layer over the canvas. */
export function canvasSelection(
  clip: ReadonlyArray<readonly [number, number]>,
): Selection {
  return selectionOf(canvasShape(clip))
}
