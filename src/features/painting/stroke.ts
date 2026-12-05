import { z } from 'zod'

/** The most points one stroke may carry: a request is refused past it. Simplification keeps a long stroke well under it. */
export const MAX_STROKE_POINTS = 20_000
/** How far, in layer pixels, a stroke's points may go from the layer's origin: the canvas size limit, with room for a layer moved off it. */
export const MAX_STROKE_COORDINATE = 1_000_000
export const MIN_BRUSH_SIZE = 1
export const MAX_BRUSH_SIZE = 5000
export const MAX_BRUSH_SPACING = 200
/** The most corners a fill's outline may have: enough for a large ellipse drawn smooth. */
export const MAX_FILL_CORNERS = 4096

/** The tools a stroke can be made with. */
export const STROKE_TOOLS = [
  'paint',
  'eraser',
  'smudge',
  'clone',
  'heal',
  'fill',
] as const
export type StrokeTool = (typeof STROKE_TOOLS)[number]

const coordinate = z
  .number()
  .min(-MAX_STROKE_COORDINATE)
  .max(MAX_STROKE_COORDINATE)

/** One place the brush passed through: x and y in the layer's own coordinates, and the pen's pressure from 0 to 1. */
export const StrokePointSchema = z.tuple([
  coordinate,
  coordinate,
  z.number().min(0).max(1),
])
export type StrokePoint = z.output<typeof StrokePointSchema>

/** The brush a stroke was made with; it belongs to the stroke, so later changes to the brush leave it as it was. */
export const BrushSchema = z.strictObject({
  /** The diameter at full pressure, in layer pixels. */
  size: z.number().min(MIN_BRUSH_SIZE).max(MAX_BRUSH_SIZE),
  /** How sharp the edge is: 0 fades from the centre, 100 is a hard edge. */
  hardness: z.number().min(0).max(100),
  /** The most the whole stroke covers, however many times it crosses itself. */
  opacity: z.number().min(1).max(100),
  /** How much each dab of the brush puts down. */
  flow: z.number().min(1).max(100),
  /** The gap between dabs, as a percentage of the size. */
  spacing: z.number().min(1).max(MAX_BRUSH_SPACING),
})
export type Brush = z.output<typeof BrushSchema>

/** The brush a smudge is made with: only its shape, since a smudge moves the colour already there rather than putting any down. */
export const SmudgeBrushSchema = BrushSchema.pick({
  size: true,
  hardness: true,
  spacing: true,
})
export type SmudgeBrush = z.output<typeof SmudgeBrushSchema>

/** The part of the layer that was over the canvas when the stroke was made, in the layer's coordinates (four corners, in order): paint is kept inside it only, so paint past the canvas edge is cut off when it is saved. */
export const StrokeClipSchema = z.tuple([
  z.tuple([coordinate, coordinate]),
  z.tuple([coordinate, coordinate]),
  z.tuple([coordinate, coordinate]),
  z.tuple([coordinate, coordinate]),
])

/** A colour to paint with, as six hex digits. */
export const StrokeColourSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #ff8000.')

const points = z
  .array(StrokePointSchema)
  .min(1, 'A stroke needs at least one point.')
  .max(
    MAX_STROKE_POINTS,
    `A stroke can have at most ${MAX_STROKE_POINTS.toLocaleString('en')} points.`,
  )

const identity = {
  /** Made by whoever draws the stroke, so the same stroke sent twice is stored once. */
  id: z.uuid(),
  clip: StrokeClipSchema,
}

const common = { ...identity, points }

export const PaintStrokeSchema = z.strictObject({
  tool: z.literal('paint'),
  colour: StrokeColourSchema,
  brush: BrushSchema,
  ...common,
})

export const EraserStrokeSchema = z.strictObject({
  tool: z.literal('eraser'),
  brush: BrushSchema,
  ...common,
})

/** Drags the colour under the brush where the stroke starts along its path, taking only the layer's own pixels (decisions 2 and 7 of the painting to-do). */
export const SmudgeStrokeSchema = z.strictObject({
  tool: z.literal('smudge'),
  /** How much of the colour it carries is kept at each step along the path: 1 barely moves it, 100 drags it the furthest. */
  strength: z.number().min(1).max(100),
  brush: SmudgeBrushSchema,
  ...common,
})
export type SmudgeStroke = z.output<typeof SmudgeStrokeSchema>

/** What a clone or heal stroke copies from (decision 31 of the painting to-do): the layer as it was before the stroke, or the layer as the stroke paints it, so a dab can copy what an earlier dab of the same stroke put down. */
export const STROKE_SAMPLINGS = ['before', 'live'] as const
export type StrokeSampling = (typeof STROKE_SAMPLINGS)[number]

const offsetCoordinate = z
  .number()
  .min(-2 * MAX_STROKE_COORDINATE)
  .max(2 * MAX_STROKE_COORDINATE)

const sampled = {
  brush: BrushSchema,
  /** From each point of the stroke to the point it copies, in the layer's own coordinates (decision 30): the source is the point plus the offset. */
  offset: z.tuple([offsetCoordinate, offsetCoordinate]),
  sampling: z.enum(STROKE_SAMPLINGS),
  ...common,
}

/** Copies the layer's own pixels from the source, at the offset, under the brush (decisions 29 to 31). */
export const CloneStrokeSchema = z.strictObject({
  tool: z.literal('clone'),
  ...sampled,
})
export type CloneStroke = z.output<typeof CloneStrokeSchema>

/** Copies like a clone, then blends what it copied into the pixels around it with no seam (decision 32). */
export const HealStrokeSchema = z.strictObject({
  tool: z.literal('heal'),
  ...sampled,
})
export type HealStroke = z.output<typeof HealStrokeSchema>

/**
 * A closed shape filled with one colour (decision 4 of the agent painting
 * to-do): its outline's corners in the layer's own coordinates, filled by the
 * non-zero rule, faded by its opacity and cut to its clip. It has no brush and
 * no points, since nothing is dabbed along a path.
 */
export const FillStrokeSchema = z.strictObject({
  tool: z.literal('fill'),
  colour: StrokeColourSchema,
  /** How much the fill covers where it is wholly inside, from 1 to 100. */
  opacity: z.number().min(1).max(100),
  outline: z
    .array(z.tuple([coordinate, coordinate]))
    .min(3, 'A fill needs at least three corners.')
    .max(
      MAX_FILL_CORNERS,
      `A fill can have at most ${MAX_FILL_CORNERS.toLocaleString('en')} corners.`,
    ),
  ...identity,
})
export type FillStroke = z.output<typeof FillStrokeSchema>

/** A stroke made with a brush, from the moment the pen goes down to when it lifts; or a fill. */
export const StrokeSchema = z.discriminatedUnion('tool', [
  PaintStrokeSchema,
  EraserStrokeSchema,
  SmudgeStrokeSchema,
  CloneStrokeSchema,
  HealStrokeSchema,
  FillStrokeSchema,
])
export type Stroke = z.output<typeof StrokeSchema>

/** A stroke dabbed along a path with a brush: every kind but a fill. */
export type BrushStroke = Exclude<Stroke, FillStroke>

/** Whether a stroke is dabbed along a path with a brush, rather than a fill. */
export function isBrushStroke(stroke: Stroke): stroke is BrushStroke {
  return stroke.tool !== 'fill'
}

/** What is wrong with a stroke, starting with the field it is in, or undefined when it can be saved. */
export function strokeProblem(candidate: unknown): string | undefined {
  const checked = StrokeSchema.safeParse(candidate)
  if (checked.success) return undefined
  const issue = checked.error.issues[0]
  if (issue === undefined) return 'That stroke is not valid.'
  const field = issue.path.length === 0 ? 'stroke' : issue.path.join('.')
  return `${field}: ${issue.message}`
}
