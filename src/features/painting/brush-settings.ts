import { z } from 'zod'

import type { Vector } from '@/features/painting/layer-space'
import { DEFAULT_SAMPLING } from '@/features/painting/sampled-strokes'
import {
  BrushSchema,
  BucketStrokeSchema,
  GradientStrokeFieldsSchema,
  SmudgeBrushSchema,
  SmudgeStrokeSchema,
  STROKE_SAMPLINGS,
  StrokeColourSchema,
} from '@/features/painting/stroke'
import type { Brush, SmudgeBrush } from '@/features/painting/stroke'
import { SHAPE_KINDS } from '@/features/painting/shapes'
import type { ShapeKind } from '@/features/painting/shapes'

/**
 * What every stroke tool keeps of its own in this browser (decision 18 of the
 * painting to-do): whether a pen's pressure changes its size, and the shape
 * each stroke takes with it. They belong to the tool, not to a layer or a
 * document, so the brush and the eraser each have their own (decision 26).
 */
const pressure = {
  /** Whether a pen pressing lightly draws a narrower line; a mouse always draws at full size. */
  pressure: z.boolean(),
}

const StrokeToolSettingsSchema = z.strictObject({
  ...pressure,
  ...BrushSchema.shape,
})

export type StrokeToolSettings = z.output<typeof StrokeToolSettingsSchema>

/** The brush's settings: its shape and the colour it paints. */
export const BrushSettingsSchema = StrokeToolSettingsSchema.extend({
  colour: StrokeColourSchema,
})

export type BrushSettings = z.output<typeof BrushSettingsSchema>

/** The eraser's settings: its shape only, since it takes pixels away. */
export const EraserSettingsSchema = StrokeToolSettingsSchema

export type EraserSettings = z.output<typeof EraserSettingsSchema>

/** The smudge's settings: its shape and how far it drags colour, with no opacity or flow, since it puts no colour down (section 3 of the painting to-do). */
export const SmudgeSettingsSchema = z.strictObject({
  ...pressure,
  ...SmudgeBrushSchema.shape,
  strength: SmudgeStrokeSchema.shape.strength,
})

export type SmudgeSettings = z.output<typeof SmudgeSettingsSchema>

/** The clone's and the heal's settings (decisions 30, 31 and 33): a full brush, whether the source stays aligned from one stroke to the next, and what they sample. Each tool keeps its own. */
export const SampledSettingsSchema = StrokeToolSettingsSchema.extend({
  aligned: z.boolean(),
  sampling: z.enum(STROKE_SAMPLINGS),
})

export type SampledSettings = z.output<typeof SampledSettingsSchema>

/**
 * A shape tool's settings (decisions 3 and 8 of the agent painting to-do):
 * whether a closed shape is filled and a polyline closed, and its own colour
 * and brush, apart from the brush tool's. Each shape tool keeps its own. A
 * shape is drawn at full pressure, so it has no pen pressure setting.
 */
export const ShapeSettingsSchema = z.strictObject({
  /** Fills a closed shape with the colour, at the opacity, rather than drawing its outline. */
  fill: z.boolean(),
  /** Takes a polyline back to its first point. */
  closed: z.boolean(),
  colour: StrokeColourSchema,
  ...BrushSchema.shape,
})

export type ShapeSettings = z.output<typeof ShapeSettingsSchema>

/** The gradient tool's settings (decision 34 of the painting to-do): linear or radial, its colour stops and how much it covers. Where it starts and ends is dragged on the canvas. */
export const GradientSettingsSchema = GradientStrokeFieldsSchema.pick({
  type: true,
  stops: true,
  opacity: true,
})

export type GradientSettings = z.output<typeof GradientSettingsSchema>

/** The paint bucket's settings (decision 35 of the painting to-do): its colour, how much it covers, how far a colour may be from the one clicked and whether only joined pixels are filled. */
export const BucketSettingsSchema = BucketStrokeSchema.pick({
  colour: true,
  opacity: true,
  tolerance: true,
  contiguous: true,
})

export type BucketSettings = z.output<typeof BucketSettingsSchema>

export const DEFAULT_GRADIENT_SETTINGS: Readonly<GradientSettings> = {
  type: 'linear',
  stops: [
    { colour: '#000000', at: 0 },
    { colour: '#ffffff', at: 100 },
  ],
  opacity: 100,
}

export const DEFAULT_BUCKET_SETTINGS: Readonly<BucketSettings> = {
  colour: '#000000',
  opacity: 100,
  tolerance: 32,
  contiguous: true,
}

/** The gradient settings read back from this browser. */
export function storedGradientSettings(stored: unknown): GradientSettings {
  return storedSettings(
    GradientSettingsSchema,
    GradientSettingsSchema.shape,
    DEFAULT_GRADIENT_SETTINGS,
    stored,
  )
}

/** The paint bucket settings read back from this browser. */
export function storedBucketSettings(stored: unknown): BucketSettings {
  return storedSettings(
    BucketSettingsSchema,
    BucketSettingsSchema.shape,
    DEFAULT_BUCKET_SETTINGS,
    stored,
  )
}

/** A tool's settings with the kind of stroke it makes, as a stroke being drawn takes them; a clone or heal also takes the offset it was started with. */
export type StrokeSettings =
  | ({ tool: 'paint' } & BrushSettings)
  | ({ tool: 'eraser' } & EraserSettings)
  | ({ tool: 'smudge' } & SmudgeSettings)
  | ({ tool: 'clone' | 'heal'; offset: Vector } & SampledSettings)

const DEFAULT_STROKE_TOOL_SETTINGS: Readonly<StrokeToolSettings> = {
  pressure: true,
  size: 20,
  hardness: 80,
  opacity: 100,
  flow: 100,
  spacing: 10,
}

export const DEFAULT_BRUSH_SETTINGS: Readonly<BrushSettings> = {
  ...DEFAULT_STROKE_TOOL_SETTINGS,
  colour: '#000000',
}

export const DEFAULT_SHAPE_SETTINGS: Readonly<ShapeSettings> = {
  fill: false,
  closed: false,
  colour: '#000000',
  size: 4,
  hardness: 100,
  opacity: 100,
  flow: 100,
  spacing: 10,
}

export const DEFAULT_ERASER_SETTINGS: Readonly<EraserSettings> = {
  ...DEFAULT_STROKE_TOOL_SETTINGS,
}

export const DEFAULT_SMUDGE_SETTINGS: Readonly<SmudgeSettings> = {
  pressure: true,
  size: 30,
  hardness: 50,
  spacing: 10,
  strength: 50,
}

export const DEFAULT_CLONE_SETTINGS: Readonly<SampledSettings> = {
  ...DEFAULT_STROKE_TOOL_SETTINGS,
  aligned: true,
  sampling: DEFAULT_SAMPLING,
}

export const DEFAULT_HEAL_SETTINGS: Readonly<SampledSettings> = {
  ...DEFAULT_STROKE_TOOL_SETTINGS,
  aligned: true,
  sampling: DEFAULT_SAMPLING,
}

/** Settings read back from this browser, each field checked on its own: one that is missing or not valid is its default, and anything else is dropped. */
export function storedSettings<T extends object>(
  schema: z.ZodType<T>,
  fields: Readonly<Record<string, z.ZodType>>,
  defaults: Readonly<T>,
  stored: unknown,
): T {
  const settings: T = { ...defaults }
  if (typeof stored !== 'object' || stored === null) return settings
  for (const [key, field] of Object.entries(fields)) {
    const checked = field.safeParse(Reflect.get(stored, key))
    if (checked.success) Reflect.set(settings, key, checked.data)
  }
  return schema.parse(settings)
}

/** The brush settings read back from this browser. */
export function storedBrushSettings(stored: unknown): BrushSettings {
  return storedSettings(
    BrushSettingsSchema,
    BrushSettingsSchema.shape,
    DEFAULT_BRUSH_SETTINGS,
    stored,
  )
}

/** The eraser settings read back from this browser. */
export function storedEraserSettings(stored: unknown): EraserSettings {
  return storedSettings(
    EraserSettingsSchema,
    EraserSettingsSchema.shape,
    DEFAULT_ERASER_SETTINGS,
    stored,
  )
}

/** The smudge settings read back from this browser. */
export function storedSmudgeSettings(stored: unknown): SmudgeSettings {
  return storedSettings(
    SmudgeSettingsSchema,
    SmudgeSettingsSchema.shape,
    DEFAULT_SMUDGE_SETTINGS,
    stored,
  )
}

/** The clone settings read back from this browser. */
export function storedCloneSettings(stored: unknown): SampledSettings {
  return storedSettings(
    SampledSettingsSchema,
    SampledSettingsSchema.shape,
    DEFAULT_CLONE_SETTINGS,
    stored,
  )
}

/** The heal settings read back from this browser. */
export function storedHealSettings(stored: unknown): SampledSettings {
  return storedSettings(
    SampledSettingsSchema,
    SampledSettingsSchema.shape,
    DEFAULT_HEAL_SETTINGS,
    stored,
  )
}

/** What a stroke made now keeps of the tool that made it. */
export function strokeBrush(settings: StrokeToolSettings): Brush {
  return {
    size: settings.size,
    hardness: settings.hardness,
    opacity: settings.opacity,
    flow: settings.flow,
    spacing: settings.spacing,
  }
}

/** What a smudge made now keeps of the smudge's shape. */
export function smudgeBrush(settings: SmudgeSettings): SmudgeBrush {
  return {
    size: settings.size,
    hardness: settings.hardness,
    spacing: settings.spacing,
  }
}

/** Every shape tool's settings, by the shape it draws. */
export type ShapeToolSettings = Readonly<Record<ShapeKind, ShapeSettings>>

export const DEFAULT_SHAPE_TOOL_SETTINGS: ShapeToolSettings = {
  line: DEFAULT_SHAPE_SETTINGS,
  polyline: DEFAULT_SHAPE_SETTINGS,
  rectangle: DEFAULT_SHAPE_SETTINGS,
  ellipse: DEFAULT_SHAPE_SETTINGS,
  curve: DEFAULT_SHAPE_SETTINGS,
}

/** Every shape tool's settings read back from this browser, each tool's on its own. */
export function storedShapeToolSettings(stored: unknown): ShapeToolSettings {
  const settings: Partial<Record<ShapeKind, ShapeSettings>> = {}
  for (const kind of SHAPE_KINDS) {
    const own =
      typeof stored === 'object' && stored !== null
        ? Reflect.get(stored, kind)
        : undefined
    settings[kind] = storedSettings(
      ShapeSettingsSchema,
      ShapeSettingsSchema.shape,
      DEFAULT_SHAPE_SETTINGS,
      own,
    )
  }
  return { ...DEFAULT_SHAPE_TOOL_SETTINGS, ...settings }
}
