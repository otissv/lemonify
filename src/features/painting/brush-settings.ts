import { z } from 'zod'

import {
  BrushSchema,
  SmudgeBrushSchema,
  SmudgeStrokeSchema,
  StrokeColourSchema,
} from '@/features/painting/stroke'
import type { Brush, SmudgeBrush } from '@/features/painting/stroke'

/**
 * What every stroke tool keeps of its own in this browser (decision 18 of the
 * painting to-do): whether a pen's pressure changes its size, and the shape
 * each stroke takes with it. They belong to the tool, not to a layer or a
 * document, so the brush and the eraser each have their own (decision 28).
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

/** A tool's settings with the kind of stroke it makes, as a stroke being drawn takes them. */
export type StrokeSettings =
  | ({ tool: 'paint' } & BrushSettings)
  | ({ tool: 'eraser' } & EraserSettings)
  | ({ tool: 'smudge' } & SmudgeSettings)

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

/** Settings read back from this browser, each field checked on its own: one that is missing or not valid is its default, and anything else is dropped. */
function storedSettings<T extends object>(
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
