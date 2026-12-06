import { z } from 'zod'

import { PaintingSchema } from '@/features/painting/painting'
import {
  MAX_SELECTION_RADIUS,
  SELECTION_MODES,
  SelectionStepSchema,
} from '@/features/painting/selection'
import { PlaceSchema } from '@/features/painting/stroke-limits'
import { layerSettingsSchema } from '@/features/pipeline/layer'
import {
  MAX_MASK_IMAGES,
  MAX_MASK_STEPS,
} from '@/features/pipeline/pipeline-limits'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

/** The fewest and most points a curve has. */
export const MIN_CURVE_POINTS = 2
export const MAX_CURVE_POINTS = 16
/** The narrowest and widest levels gamma, as in Photoshop. */
export const MIN_LEVELS_GAMMA = 0.1
export const MAX_LEVELS_GAMMA = 9.99

export const MASK_GRADIENT_TYPES = ['linear', 'radial'] as const
export const MASK_IMAGE_CHANNELS = ['brightness', 'alpha'] as const
export type MaskImageChannel = (typeof MASK_IMAGE_CHANNELS)[number]

const mode = z.enum(SELECTION_MODES)
const tone = z.number().int().min(0).max(BYTE_MAX)

/** A gradient that shows fully at `from` and not at all at `to`: along the line for a linear one, out to `to`'s distance for a radial one. */
export const MaskGradientSchema = z
  .strictObject({
    type: z.enum(MASK_GRADIENT_TYPES),
    from: PlaceSchema,
    to: PlaceSchema,
  })
  .refine(
    (gradient) =>
      gradient.from[0] !== gradient.to[0] ||
      gradient.from[1] !== gradient.to[1],
    'A gradient needs two different points.',
  )
export type MaskGradient = z.output<typeof MaskGradientSchema>

/** A library image used by its brightness or its transparency, placed like a layer (decision 12). */
export const MaskImageSchema = layerSettingsSchema
  .pick({
    fit: true,
    anchor: true,
    x: true,
    y: true,
    scale: true,
    rotation: true,
  })
  .extend({
    sourceId: z.uuid(),
    channel: z.enum(MASK_IMAGE_CHANNELS),
  })
export type MaskImage = z.output<typeof MaskImageSchema>

const LevelsSchema = z
  .strictObject({
    op: z.literal('levels'),
    inputBlack: tone,
    inputWhite: tone,
    gamma: z.number().min(MIN_LEVELS_GAMMA).max(MAX_LEVELS_GAMMA),
    outputBlack: tone,
    outputWhite: tone,
  })
  .refine(
    (levels) => levels.inputBlack < levels.inputWhite,
    'The input black point must be below the input white point.',
  )

const CurvesSchema = z.strictObject({
  op: z.literal('curves'),
  points: z
    .array(z.tuple([tone, tone]))
    .min(MIN_CURVE_POINTS, `A curve needs at least ${MIN_CURVE_POINTS} points.`)
    .max(
      MAX_CURVE_POINTS,
      `A curve can have at most ${MAX_CURVE_POINTS} points.`,
    )
    .refine((points) => {
      for (let index = 1; index < points.length; index += 1) {
        if ((points[index]?.[0] ?? 0) <= (points[index - 1]?.[0] ?? 0))
          return false
      }
      return true
    }, "A curve's points go from left to right, each further right than the one before."),
})

/** One step of making a mask (decisions 4, 8 and 13): a selection's steps, a gradient, an image, where its painting is laid, a blur, levels or curves. */
export const MaskStepSchema = z.discriminatedUnion('op', [
  ...SelectionStepSchema.options,
  z.strictObject({
    op: z.literal('gradient'),
    mode,
    gradient: MaskGradientSchema,
  }),
  z.strictObject({ op: z.literal('image'), mode, image: MaskImageSchema }),
  /** Where the mask's painting is laid over the steps before it. */
  z.strictObject({ op: z.literal('painting') }),
  /** A Gaussian blur of this radius, in the mask's pixels, as Photoshop's Gaussian Blur filter. */
  z.strictObject({
    op: z.literal('blur'),
    radius: z.number().positive().max(MAX_SELECTION_RADIUS),
  }),
  LevelsSchema,
  CurvesSchema,
])
export type MaskStep = z.output<typeof MaskStepSchema>

function countOf(steps: ReadonlyArray<MaskStep>, op: MaskStep['op']): number {
  let count = 0
  for (const step of steps) if (step.op === op) count += 1
  return count
}

/**
 * A mask (decisions 4 and 8): white shows, black hides, grey shows partly.
 * It starts black and its steps are worked out in order by shared CPU code
 * (`mask-coverage.ts`, decision 9). `painting` holds the brush strokes
 * painted on it, kept in the stroke log as a pixel layer's are (decision 6),
 * laid where its `painting` step is. `density` below 100 makes the whole
 * mask hide less, as Photoshop's mask density does.
 */
export const MaskSchema = z
  .strictObject({
    density: z.number().min(0).max(PERCENT).default(PERCENT),
    steps: z
      .array(MaskStepSchema)
      .max(MAX_MASK_STEPS, `A mask can have at most ${MAX_MASK_STEPS} steps.`),
    painting: PaintingSchema.optional(),
  })
  .superRefine((mask, context) => {
    if (countOf(mask.steps, 'image') > MAX_MASK_IMAGES)
      context.addIssue({
        code: 'custom',
        path: ['steps'],
        message: `A mask can use at most ${MAX_MASK_IMAGES} images.`,
      })
    const paintings = countOf(mask.steps, 'painting')
    if (paintings > 1)
      context.addIssue({
        code: 'custom',
        path: ['steps'],
        message: 'A mask can be painted at one place in its list only.',
      })
    if (paintings === 1 && mask.painting === undefined)
      context.addIssue({
        code: 'custom',
        path: ['painting'],
        message: 'A mask with a painting step needs a painting.',
      })
  })
export type Mask = z.output<typeof MaskSchema>

/** What is wrong with a mask, starting with the field it is in, or undefined when it can be saved. */
export function maskProblem(candidate: unknown): string | undefined {
  const checked = MaskSchema.safeParse(candidate)
  if (checked.success) return undefined
  const issue = checked.error.issues[0]
  if (issue === undefined) return 'That mask is not valid.'
  const field = issue.path.length === 0 ? 'mask' : issue.path.join('.')
  return `${field}: ${issue.message}`
}
