import { z } from 'zod'

import { StepMaskSchema } from '@/features/masks/mask'
import { DEFAULT_GRADIENT_SETTINGS } from '@/features/painting/brush-settings'
import {
  GRADIENT_TYPES,
  GradientStrokeFieldsSchema,
  StrokeColourSchema,
  withGradientEndsApart,
} from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'
import { paintedStroke } from '@/features/painting/stroke-digest'
import {
  DEFAULT_LAYER_SETTINGS,
  MAX_LAYER_OPACITY,
  layerSettingsSchema,
} from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
import type { LayerKindDefinition } from '@/features/pipeline/layer-kind-types'
import type { Size } from '@/features/pipeline/layer-geometry'
import {
  stepClippedSchema,
  stepEnabledSchema,
  stepNameSchema,
} from '@/features/pipeline/step-common'

/** The kind of layer that draws a gradient over the whole of itself (fill layers section 1). */
export const GRADIENT_LAYER_KIND = 'gradient-layer'
/** The kind of layer that covers the whole of itself with one colour (fill layers decision 1). */
export const COLOUR_LAYER_KIND = 'colour-layer'

/** How far past the canvas a gradient's end may be, as a share of the canvas side. */
export const MAX_FILL_SHARE = 1000

const shareSchema = z.number().min(-MAX_FILL_SHARE).max(MAX_FILL_SHARE)

/**
 * What a gradient layer draws: the gradient tool's type and colour stops,
 * with its start and end as shares of the canvas (0 is the left or top edge,
 * 100 the right or bottom), so it keeps its place whatever size the canvas
 * is, as a workflow's canvas changes with its input.
 */
export const GradientFillSchema = withGradientEndsApart(
  z.strictObject({
    type: z.enum(GRADIENT_TYPES),
    from: z.tuple([shareSchema, shareSchema]),
    to: z.tuple([shareSchema, shareSchema]),
    stops: GradientStrokeFieldsSchema.shape.stops,
  }),
)
export type GradientFill = z.output<typeof GradientFillSchema>

/** What a colour layer draws: one colour; how much it covers is the layer's opacity. */
export const ColourFillSchema = z.strictObject({ colour: StrokeColourSchema })
export type ColourFill = z.output<typeof ColourFillSchema>

/** Either kind of fill, as a change carries it; the layer's kind says which it must be. */
export const FillSchema = z.union([GradientFillSchema, ColourFillSchema])
export type Fill = z.output<typeof FillSchema>

const fillLayerCommon = {
  id: z.uuid(),
  enabled: stepEnabledSchema,
  name: stepNameSchema,
  mask: StepMaskSchema.optional(),
  clipped: stepClippedSchema,
  ...layerSettingsSchema.shape,
}

export const gradientLayerStepSchema = z.strictObject({
  kind: z.literal(GRADIENT_LAYER_KIND),
  ...fillLayerCommon,
  fill: GradientFillSchema,
})

export const colourLayerStepSchema = z.strictObject({
  kind: z.literal(COLOUR_LAYER_KIND),
  ...fillLayerCommon,
  fill: ColourFillSchema,
})

export type GradientLayerStep = z.output<typeof gradientLayerStepSchema>
export type ColourLayerStep = z.output<typeof colourLayerStepSchema>
export type FillLayerStep = GradientLayerStep | ColourLayerStep

export const DEFAULT_GRADIENT_FILL: GradientFill = {
  type: DEFAULT_GRADIENT_SETTINGS.type,
  from: [0, 50],
  to: [100, 50],
  stops: DEFAULT_GRADIENT_SETTINGS.stops,
}

export const DEFAULT_COLOUR_FILL: ColourFill = { colour: '#000000' }

export function createGradientLayerStep(
  fill: Partial<GradientFill> = {},
): GradientLayerStep {
  return {
    id: crypto.randomUUID(),
    kind: GRADIENT_LAYER_KIND,
    enabled: true,
    ...DEFAULT_LAYER_SETTINGS,
    fill: GradientFillSchema.parse({ ...DEFAULT_GRADIENT_FILL, ...fill }),
  }
}

export function createColourLayerStep(
  fill: Partial<ColourFill> = {},
): ColourLayerStep {
  return {
    id: crypto.randomUUID(),
    kind: COLOUR_LAYER_KIND,
    enabled: true,
    ...DEFAULT_LAYER_SETTINGS,
    fill: ColourFillSchema.parse({ ...DEFAULT_COLOUR_FILL, ...fill }),
  }
}

export function isGradientLayer(step: {
  kind: string
}): step is GradientLayerStep {
  return step.kind === GRADIENT_LAYER_KIND
}

export function isColourLayer(step: { kind: string }): step is ColourLayerStep {
  return step.kind === COLOUR_LAYER_KIND
}

/** Whether a step is a fill layer: a layer drawn from its settings rather than an image. */
export function isFillLayer(step: { kind: string }): step is FillLayerStep {
  return isGradientLayer(step) || isColourLayer(step)
}

/** The fill a layer of this kind takes, checked against its kind; throws a ZodError for one of the other kind or one that is not whole. */
export function fillOfKind(step: FillLayerStep, fill: unknown): Fill {
  return isGradientLayer(step)
    ? GradientFillSchema.parse(fill)
    : ColourFillSchema.parse(fill)
}

/** The settings of each kind's fill, as a front door names them beside the placement settings. */
const FILL_KEYS: Readonly<
  Record<FillLayerStep['kind'], ReadonlyArray<string>>
> = {
  [GRADIENT_LAYER_KIND]: ['type', 'from', 'to', 'stops'],
  [COLOUR_LAYER_KIND]: ['colour'],
}

/** A fill layer's settings as one object (the CLI's `--settings`), split into its fill's and its placement's. */
export function splitFillSettings(
  kind: FillLayerStep['kind'],
  settings: Readonly<Record<string, unknown>>,
): { fill: Record<string, unknown>; placement: Record<string, unknown> } {
  const fill: Record<string, unknown> = {}
  const placement: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(settings)) {
    if (FILL_KEYS[kind].includes(key)) fill[key] = value
    else placement[key] = value
  }
  return { fill, placement }
}

/** A new fill layer of this kind from its settings as one object: what is not given starts as a new layer does. Throws a ZodError for settings it does not take. */
export function fillLayerFromSettings(
  kind: FillLayerStep['kind'],
  settings: Readonly<Record<string, unknown>>,
): FillLayerStep {
  const { fill, placement } = splitFillSettings(kind, settings)
  const start =
    kind === GRADIENT_LAYER_KIND
      ? createGradientLayerStep()
      : createColourLayerStep()
  return {
    ...start,
    ...layerSettingsSchema.parse(placement),
    fill: fillOfKind(start, { ...start.fill, ...fill }),
  } as FillLayerStep
}

type Place = [number, number]

/** The whole of a layer with no image, which is the canvas at its natural size, in the layer's own coordinates. */
function wholeFrame(canvas: Size): [Place, Place, Place, Place] {
  return [
    [0, 0],
    [canvas.width, 0],
    [canvas.width, canvas.height],
    [0, canvas.height],
  ]
}

const PERCENT = 100

function placeOf(share: readonly [number, number], canvas: Size): Place {
  return [
    (share[0] * canvas.width) / PERCENT,
    (share[1] * canvas.height) / PERCENT,
  ]
}

/**
 * The one stroke a fill layer is drawn as, over the whole of the layer: the
 * gradient tool's gradient, or a fill of the whole frame. The layer is drawn
 * as an empty pixel layer painted with it, so a fill is drawn the same way
 * as the tool's, on the server and in each browser engine.
 */
export function fillLayerStroke(step: FillLayerStep, canvas: Size): Stroke {
  const clip = wholeFrame(canvas)
  if (isGradientLayer(step)) {
    const { type, from, to, stops } = step.fill
    return {
      tool: 'gradient',
      type,
      from: placeOf(from, canvas),
      to: placeOf(to, canvas),
      stops,
      opacity: MAX_LAYER_OPACITY,
      id: step.id,
      clip,
    }
  }
  return {
    tool: 'fill',
    colour: step.fill.colour,
    opacity: MAX_LAYER_OPACITY,
    outline: wholeFrame(canvas),
    id: step.id,
    clip,
  }
}

/** The parts of a row that say how a layer is placed, when they are not the defaults. */
function placementParts(settings: LayerSettings): string[] {
  const parts: string[] = []
  if (settings.opacity !== MAX_LAYER_OPACITY) parts.push(`${settings.opacity}%`)
  if (settings.blend !== DEFAULT_LAYER_SETTINGS.blend)
    parts.push(settings.blend)
  return parts
}

const GRADIENT_TYPE_NAMES: Readonly<Record<GradientFill['type'], string>> = {
  linear: 'Linear',
  radial: 'Radial',
}

function fillLayerKind<Step extends FillLayerStep>(
  title: string,
  describe: (step: Step) => string,
): LayerKindDefinition<Step> {
  return {
    title,
    tools: [],
    sourceIds: () => [],
    withSourceIds: (step) => step,
    uses: () => undefined,
    withUsedIds: (step) => step,
    problem: () => undefined,
    display: (step) => ({
      text: [describe(step), ...placementParts(step)].join(' · '),
      problem: false,
    }),
    async plan(step, _lookup, canvas) {
      return {
        state: 'painted',
        strokes: [
          await paintedStroke(fillLayerStroke(step, canvas), undefined),
        ],
        identity: step,
      }
    },
  }
}

export const gradientLayerKind = fillLayerKind<GradientLayerStep>(
  'Gradient layer',
  ({ fill }) =>
    `${GRADIENT_TYPE_NAMES[fill.type]} gradient · ${fill.stops.length} colour stops`,
)

export const colourLayerKind = fillLayerKind<ColourLayerStep>(
  'Colour layer',
  ({ fill }) => fill.colour,
)
