import { z } from 'zod'

import { PaintingSchema } from '@/features/painting/painting'
import { SelectionStepSchema } from '@/features/painting/selection'
import type { Selection, SelectionStep } from '@/features/painting/selection'
import type { AppliedMask, PlainStroke } from '@/features/painting/stroke'
import {
  MAX_SELECTION_RADIUS,
  SELECTION_MODES,
  StrengthSchema,
} from '@/features/painting/selection-modes'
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
export const MaskStepSchema = z.lazy(() =>
  z.discriminatedUnion('op', [
    ...SelectionStepSchema.options,
    z.strictObject({
      op: z.literal('gradient'),
      mode,
      strength: StrengthSchema,
      gradient: MaskGradientSchema,
    }),
    z.strictObject({
      op: z.literal('image'),
      mode,
      strength: StrengthSchema,
      image: MaskImageSchema,
    }),
    /** Where the mask's painting is laid over the steps before it. */
    z.strictObject({ op: z.literal('painting') }),
    /** A Gaussian blur of this radius, in the mask's pixels, as Photoshop's Gaussian Blur filter. */
    z.strictObject({
      op: z.literal('blur'),
      radius: z.number().positive().max(MAX_SELECTION_RADIUS),
    }),
    LevelsSchema,
    CurvesSchema,
  ]),
)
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
const maskFields = {
  density: z.number().min(0).max(PERCENT).default(PERCENT),
  steps: z
    .array(MaskStepSchema)
    .max(MAX_MASK_STEPS, `A mask can have at most ${MAX_MASK_STEPS} steps.`),
  painting: PaintingSchema.optional(),
}

function maskRules(
  mask: { steps: ReadonlyArray<MaskStep>; painting?: unknown },
  context: z.RefinementCtx,
): void {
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
}

export const MaskSchema = z.strictObject(maskFields).superRefine(maskRules)
export type Mask = z.output<typeof MaskSchema>

/**
 * A step's own mask (decisions 3, 5 and 7): a mask, whether it is on
 * (switched off it is kept and changes nothing, as Photoshop's Disable
 * Layer Mask), and whether it is pinned to the canvas. Unpinned, a layer's
 * mask is in the layer's own coordinates, so it moves, scales and turns
 * with the layer; pinned, and on any step that is not a layer, it lies over
 * the canvas.
 */
export const StepMaskSchema = z
  .strictObject({
    ...maskFields,
    enabled: z.boolean().default(true),
    pinned: z.boolean().default(false),
  })
  .superRefine(maskRules)
export type StepMask = z.output<typeof StepMaskSchema>

/** A mask as a step's mask: on, and pinned only when asked. */
export function asStepMask(mask: Mask, pinned = false): StepMask {
  return { ...mask, enabled: true, pinned }
}

/** The mask alone, without a step mask's switch and pin. */
export function maskOf({
  enabled: _enabled,
  pinned: _pinned,
  ...mask
}: StepMask): Mask {
  return mask
}

/** A mask that shows everything, as a new mask layer starts (Photoshop's Reveal All). */
export const REVEAL_ALL: Mask = { density: PERCENT, steps: [{ op: 'invert' }] }

/** The masks loaded as selections that a list of steps holds, in order. */
export function loadedMasks(steps: ReadonlyArray<MaskStep>): AppliedMask[] {
  const found: AppliedMask[] = []
  for (const step of steps)
    if (step.op === 'shape' && step.shape.kind === 'mask')
      found.push(step.shape.mask)
  return found
}

function addSourceIds(steps: ReadonlyArray<MaskStep>, ids: Set<string>): void {
  for (const step of steps)
    if (step.op === 'image') ids.add(step.image.sourceId)
  for (const loaded of loadedMasks(steps)) {
    addSourceIds(loaded.mask.steps, ids)
    for (const stroke of loaded.painting ?? [])
      addSourceIds(stroke.selection?.steps ?? [], ids)
  }
}

/** The library images a list of mask or selection steps uses, those of the masks loaded in it included, in order of first use. */
export function stepsSourceIds(steps: ReadonlyArray<MaskStep>): string[] {
  const ids = new Set<string>()
  addSourceIds(steps, ids)
  return [...ids]
}

/** The library images a mask uses, those of the masks loaded in it included, in order of first use. */
export function maskSourceIds(mask: Mask): string[] {
  return stepsSourceIds(mask.steps)
}

/** How deep masks loaded as selections sit inside the steps: 0 when none is. */
export function maskNesting(steps: ReadonlyArray<MaskStep>): number {
  let deepest = 0
  for (const loaded of loadedMasks(steps)) {
    let inner = maskNesting(loaded.mask.steps)
    for (const stroke of loaded.painting ?? [])
      inner = Math.max(inner, maskNesting(stroke.selection?.steps ?? []))
    deepest = Math.max(deepest, inner + 1)
  }
  return deepest
}

function isSelectionStep(step: MaskStep): step is SelectionStep {
  return (
    step.op === 'shape' ||
    step.op === 'invert' ||
    step.op === 'feather' ||
    step.op === 'grow'
  )
}

function renamedLoaded(
  loaded: AppliedMask,
  ids: ReadonlyMap<string, string>,
): AppliedMask {
  const renamed: AppliedMask = {
    ...loaded,
    mask: withMaskSourceIds(loaded.mask, ids),
  }
  if (loaded.painting === undefined) return renamed
  const painting: PlainStroke[] = []
  for (const stroke of loaded.painting)
    painting.push(
      stroke.selection === undefined
        ? stroke
        : { ...stroke, selection: renamedSelection(stroke.selection, ids) },
    )
  return { ...renamed, painting }
}

function renamedSelectionStep(
  step: SelectionStep,
  ids: ReadonlyMap<string, string>,
): SelectionStep {
  if (step.op !== 'shape' || step.shape.kind !== 'mask') return step
  return {
    ...step,
    shape: { ...step.shape, mask: renamedLoaded(step.shape.mask, ids) },
  }
}

/** The selection with each library image the masks loaded in it read renamed by `ids`. Throws a RangeError naming an image that has no entry. */
export function renamedSelection(
  selection: Selection,
  ids: ReadonlyMap<string, string>,
): Selection {
  const steps: SelectionStep[] = []
  for (const step of selection.steps)
    steps.push(renamedSelectionStep(step, ids))
  return { steps }
}

function renamedStep(
  step: MaskStep,
  ids: ReadonlyMap<string, string>,
): MaskStep {
  if (isSelectionStep(step)) return renamedSelectionStep(step, ids)
  if (step.op !== 'image') return step
  const sourceId = ids.get(step.image.sourceId)
  if (sourceId === undefined)
    throw new RangeError(`The image "${step.image.sourceId}" is not known.`)
  return { ...step, image: { ...step.image, sourceId } }
}

/** The steps with each library image renamed by `ids`, inside the masks loaded in them too. Throws a RangeError naming an image that has no entry. */
export function renamedSteps(
  steps: ReadonlyArray<MaskStep>,
  ids: ReadonlyMap<string, string>,
): MaskStep[] {
  const renamed: MaskStep[] = []
  for (const step of steps) renamed.push(renamedStep(step, ids))
  return renamed
}

/** The same mask with each library image renamed by `ids`, inside the masks loaded in it too. Throws a RangeError naming an image that has no entry. */
export function withMaskSourceIds(
  mask: Mask,
  ids: ReadonlyMap<string, string>,
): Mask {
  return { ...mask, steps: renamedSteps(mask.steps, ids) }
}

/** A mask that shows what is selected, or with `hide` hides it (Photoshop's Reveal Selection and Hide Selection), made of the selection's own steps, so it is as sharp as the selection at any size. */
export function selectionMask(selection: Selection, hide: boolean): Mask {
  const steps: MaskStep[] = [...selection.steps]
  if (hide) steps.push({ op: 'invert' })
  return { density: PERCENT, steps }
}

/** A mask that hides everything (Photoshop's Hide All): black, with no steps. */
export const HIDE_ALL: Mask = { density: PERCENT, steps: [] }

/** The mask with its step at `index` changed to `step`. */
export function withMaskStep(mask: Mask, index: number, step: MaskStep): Mask {
  const steps = [...mask.steps]
  steps[index] = step
  return { ...mask, steps }
}

/** The mask with `step` added at the end of its list. */
export function withAddedMaskStep(mask: Mask, step: MaskStep): Mask {
  return { ...mask, steps: [...mask.steps, step] }
}

/** Why a mask cannot be saved, in words for the person editing it, or undefined when it can. */
export function maskIssue(candidate: unknown): string | undefined {
  const checked = MaskSchema.safeParse(candidate)
  if (checked.success) return undefined
  return checked.error.issues[0]?.message ?? 'That mask is not valid.'
}

/** The mask without its step at `index`; without the step where it is painted, its painting goes too. */
export function withoutMaskStep(mask: Mask, index: number): Mask {
  const removed = mask.steps[index]
  const steps = mask.steps.filter((_step, at) => at !== index)
  if (removed?.op !== 'painting') return { ...mask, steps }
  const { painting: _painting, ...unpainted } = mask
  return { ...unpainted, steps }
}

/** The same mask without its painting, as it goes where nothing is painted, such as a workflow. */
export function unpaintedMask({ painting: _painting, ...mask }: Mask): Mask {
  const steps: MaskStep[] = []
  for (const step of mask.steps) if (step.op !== 'painting') steps.push(step)
  return { ...mask, steps }
}

/** What is wrong with a mask, starting with the field it is in, or undefined when it can be saved. */
export function maskProblem(candidate: unknown): string | undefined {
  const checked = MaskSchema.safeParse(candidate)
  if (checked.success) return undefined
  const issue = checked.error.issues[0]
  if (issue === undefined) return 'That mask is not valid.'
  const field = issue.path.length === 0 ? 'mask' : issue.path.join('.')
  return `${field}: ${issue.message}`
}
