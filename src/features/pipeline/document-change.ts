import { LutInputSchema } from '@/features/luts/lut-step'
import type { LutStep } from '@/features/luts/lut-step'
import {
  StepMaskSchema,
  asStepMask,
  maskOf,
  selectionMask,
} from '@/features/masks/mask'
import type { StepMask } from '@/features/masks/mask'
import { maskStrokeProblem, paintedMask } from '@/features/masks/mask-painting'
import { strokeSourceIds } from '@/features/masks/stroke-sources'
import { SelectionSchema } from '@/features/painting/selection'
import { z } from 'zod'

import { JsonValueSchema } from '@/lib/json-value'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

import {
  ContainerStepSchema,
  EmbeddedDocumentStepSchema,
  MAX_STEP_NAME_LENGTH,
  PipelineSchema,
  PipelineStepKind,
  PipelineStepSchema,
  findStep,
  insertStep,
  isContainerStep,
  isGroupMember,
  holdsEmbedded,
  placementProblem,
  GROUP_HOLDS_NO_EMBEDDED,
  moveStep,
  removeStep,
  replaceStep,
  setStepEnabled,
} from '@/features/pipeline/pipeline'
import {
  LAYER_KIND_SCHEMAS,
  isLayerStep,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import type { LayerStep } from '@/features/pipeline/layer-kinds'
import {
  FillSchema,
  GradientFillSchema,
  ColourFillSchema,
  isFillLayer,
  isGradientLayer,
} from '@/features/pipeline/fill-layer-kinds'
import type { Fill, FillLayerStep } from '@/features/pipeline/fill-layer-kinds'
import type {
  ContainerStep,
  EmbeddedDocumentStep,
  Pipeline,
  PipelineStep,
  StepLocation,
} from '@/features/pipeline/pipeline'
import { AiToolId, aiToolSchema } from '@/features/ai/ai-tools'
import {
  PortraitDepthSchema,
  PortraitFocusSettingsSchema,
} from '@/features/portrait-focus/portrait-focus'
import type { PortraitFocusStep } from '@/features/portrait-focus/portrait-focus'
import {
  isDefaultBlend,
  stepBlendSchema,
  supportsBlend,
} from '@/features/pipeline/step-blend'
import { canvasSchema, pictureSizeSchema } from '@/features/pipeline/canvas'
import {
  DEFAULT_LAYER_SETTINGS,
  layerSettingsOf,
  layerSettingsSchema,
} from '@/features/pipeline/layer'
import { AiStartingSchema, resetStep } from '@/features/pipeline/step-reset'
import { StrokeSchema } from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'
import {
  ONLY_PIXEL_LAYERS_PAINT,
  PaintingSchema,
} from '@/features/painting/painting'
import type { Painting } from '@/features/painting/painting'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { isPlacedStep } from '@/features/pipeline/placed-step'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  inputLayerCountProblem,
  inputLayerKeptProblem,
} from '@/features/pipeline/input-layer-rules'

/** The most changes the Edit history keeps for undo; older ones are dropped. */
export const MAX_HISTORY_ENTRIES = 100

/** A change to a Document's Pipeline that is not valid as asked; the message is plain words. */
/** The most steps one `set-masks` change names: a mask moved names two. */
const MAX_SET_MASKS = 2

export class InvalidChangeError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'InvalidChangeError'
  }
}

const SharpOptionsSchema = z.record(z.string(), JsonValueSchema)

/** One edit of a Pipeline. Each is one Edit history entry, and the client and the server apply it the same way. */
export const DocumentChangeSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('add-step'),
    step: PipelineStepSchema,
    index: z.number().int().nonnegative(),
    /** The group or embedded document layer to add it to; at the top of the pipeline when there is none. */
    parentId: z.string().min(1).optional(),
  }),
  z.strictObject({ type: z.literal('remove-step'), stepId: z.string().min(1) }),
  z.strictObject({
    type: z.literal('move-step'),
    stepId: z.string().min(1),
    to: z.number().int().nonnegative(),
    /** The group or embedded document layer it goes into; the top of the pipeline when there is none. */
    parentId: z.string().min(1).optional(),
  }),
  /** Wraps steps that are next to each other in one list, with this container's steps listed in order, in the container, where the first of them was. */
  z.strictObject({
    type: z.literal('group-steps'),
    group: ContainerStepSchema,
  }),
  /** Takes the steps out of a group or an embedded document layer, leaving them where it was. */
  z.strictObject({ type: z.literal('ungroup'), stepId: z.string().min(1) }),
  z.strictObject({
    type: z.literal('set-options'),
    stepId: z.string().min(1),
    options: SharpOptionsSchema,
  }),
  aiToolSchema({ type: z.literal('set-settings'), stepId: z.string().min(1) }),
  /** A Portrait focus step's focus, blur strength and depth of field (AI tools decision 27). */
  z.strictObject({
    type: z.literal('set-portrait-focus'),
    stepId: z.string().min(1),
    settings: PortraitFocusSettingsSchema,
  }),
  /** The depth a Portrait focus step blurs by, once worked out (decisions 25 and 30); null takes it away, as undo does. */
  z.strictObject({
    type: z.literal('set-portrait-depth'),
    stepId: z.string().min(1),
    depth: PortraitDepthSchema.nullable(),
  }),
  /** A LUT step's LUT, none with null, and the colour space the LUT expects (LUT decisions 6 and 8). */
  z.strictObject({
    type: z.literal('set-lut'),
    stepId: z.string().min(1),
    lutId: z.string().min(1).nullable(),
    input: LutInputSchema,
  }),
  z.strictObject({
    type: z.literal('set-layer'),
    stepId: z.string().min(1),
    settings: layerSettingsSchema,
  }),
  /** Sets what a fill layer draws: a gradient layer's gradient or a colour layer's colour (fill layers to-do). */
  z.strictObject({
    type: z.literal('set-fill'),
    stepId: z.string().min(1),
    fill: FillSchema,
  }),
  /** Makes a group an embedded document layer (placed with the default settings), or one a group again (its placement dropped). */
  z.strictObject({
    type: z.literal('set-embedded'),
    stepId: z.string().min(1),
    embedded: z.boolean(),
  }),
  /** Gives a layer an image, or, with null, takes it away and leaves the layer empty. */
  z.strictObject({
    type: z.literal('set-image'),
    stepId: z.string().min(1),
    sourceId: z.string().min(1).nullable(),
  }),
  z.strictObject({
    type: z.literal('set-enabled'),
    stepId: z.string().min(1),
    enabled: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('set-blend'),
    stepId: z.string().min(1),
    /** Null takes the blend away. */
    blend: stepBlendSchema.nullable(),
  }),
  /** Gives the pipeline a different canvas: its size and background. The steps are left as they are. */
  z.strictObject({ type: z.literal('set-canvas'), canvas: canvasSchema }),
  /** Puts a step back as a new one of its kind starts (see `resetStep`); an AI step names the settings its catalogue starts from. */
  z.strictObject({
    type: z.literal('reset-step'),
    stepId: z.string().min(1),
    ai: AiStartingSchema.optional(),
    /** The size of the picture the step acts on, which a resize starts at. */
    size: pictureSizeSchema.optional(),
  }),
  /** Puts a whole step back as it was, which is how a reset is undone. */
  z.strictObject({ type: z.literal('restore-step'), step: PipelineStepSchema }),
  /** Puts an embedded document layer holding a copy of what a document layer or workflow layer uses in that layer's place, with the layer's id. */
  z.strictObject({
    type: z.literal('convert-step'),
    step: EmbeddedDocumentStepSchema,
  }),
  /** Puts a document layer or workflow layer back where it was converted, which is how a convert is undone. */
  z.strictObject({
    type: z.literal('restore-layer'),
    step: z.discriminatedUnion('kind', [...LAYER_KIND_SCHEMAS]),
  }),
  /** Paints one stroke on a pixel layer, over its painting so far. The Edit history records it as the `set-painting` it makes, without the stroke, which is stored beside the document. */
  z.strictObject({
    type: z.literal('add-stroke'),
    stepId: z.string().min(1),
    stroke: StrokeSchema,
  }),
  /** Paints one brush stroke in grey on a step's mask, or a mask layer's, over its painting so far (masks decision 6, painting decision 26). The Edit history records it as the `set-mask` it makes; the stroke is stored beside the document. */
  z.strictObject({
    type: z.literal('add-mask-stroke'),
    stepId: z.string().min(1),
    stroke: StrokeSchema,
  }),
  /** Points a pixel layer's painting at a stroke already stored, or with null leaves it unpainted: how a stroke and a clear are undone and redone. */
  z.strictObject({
    type: z.literal('set-painting'),
    stepId: z.string().min(1),
    painting: PaintingSchema.nullable(),
  }),
  /** Gives a pixel layer a mask that shows what is selected on it, or with `hide` hides it, and selects nothing, as one change (masks decisions 11 and 13). */
  z.strictObject({
    type: z.literal('mask-from-selection'),
    stepId: z.string().min(1),
    hide: z.boolean(),
  }),
  /** Sets several steps' masks, or with null takes one away, as one change (masks decision 17): a mask moved or copied from one step to another. */
  z.strictObject({
    type: z.literal('set-masks'),
    masks: z
      .array(
        z.strictObject({
          stepId: z.string().min(1),
          mask: StepMaskSchema.nullable(),
        }),
      )
      .min(1)
      .max(MAX_SET_MASKS)
      .refine(
        (masks) =>
          new Set(masks.map(({ stepId }) => stepId)).size === masks.length,
        'Name each step once.',
      ),
  }),
  /** Takes a pixel layer's painting away, giving back its image as it was. */
  z.strictObject({
    type: z.literal('clear-painting'),
    stepId: z.string().min(1),
  }),
  /** Sets what is selected on a pixel layer, or with null selects nothing (painting decisions 36 and 41). */
  z.strictObject({
    type: z.literal('set-selection'),
    stepId: z.string().min(1),
    selection: SelectionSchema.nullable(),
  }),
  /** Sets a step's mask, its switch and its pin, or with null takes it away (masks decisions 3, 5 and 7); a mask layer's mask is what it is made of, so it is never taken away, switched off or pinned (decision 2). */
  z.strictObject({
    type: z.literal('set-mask'),
    stepId: z.string().min(1),
    mask: StepMaskSchema.nullable(),
  }),
  /** Clips a step to the step below it in its pipeline or group, or takes the clip away (masks decision 14). */
  z.strictObject({
    type: z.literal('set-clipped'),
    stepId: z.string().min(1),
    clipped: z.boolean(),
  }),
  z.strictObject({
    type: z.literal('rename-step'),
    stepId: z.string().min(1),
    /** An empty name goes back to the tool's own name. */
    name: z.string().max(MAX_STEP_NAME_LENGTH * 2),
  }),
])

export type DocumentChange = z.output<typeof DocumentChangeSchema>

const DOCUMENT_CHANGE_TYPES: ReadonlySet<unknown> =
  DocumentChangeSchema._zod.propValues.type ?? new Set()

/** Whether a change of any kind is one a document takes: every kind but the few only a workflow has. */
export function isDocumentChange(change: {
  type: string
}): change is DocumentChange {
  return DOCUMENT_CHANGE_TYPES.has(change.type)
}

/** A change and the change that undoes it; the pair is what one Edit history entry stores. */
export const HistoryPatchSchema = z.strictObject({
  forward: DocumentChangeSchema,
  inverse: DocumentChangeSchema,
})

export type HistoryPatch = z.output<typeof HistoryPatchSchema>

function requireStep(pipeline: Pipeline, stepId: string): StepLocation {
  const found = findStep(pipeline, stepId)
  if (found === undefined) {
    throw new InvalidChangeError('That step is no longer in the pipeline.')
  }
  return found
}

/** Said when a step with no step below it in its pipeline or group would be clipped. */
export const NOTHING_TO_CLIP_TO =
  'There is no step below this one to clip it to.'

/** The step with its clip set or taken away (masks decision 14); the lowest step of its pipeline or group has nothing to clip to. */
function withClipped(location: StepLocation, clipped: boolean): PipelineStep {
  const { clipped: _previous, ...unclipped } = location.step
  if (!clipped) return unclipped
  if (location.index === 0) throw new InvalidChangeError(NOTHING_TO_CLIP_TO)
  return { ...unclipped, clipped: true }
}

/** Said when a mask layer's mask would be taken away. */
export const MASK_LAYER_NEEDS_MASK = 'A mask layer needs a mask.'

/** Said when a mask layer's mask would be switched off or pinned. */
export const MASK_LAYER_MASK_ONLY =
  "A mask layer's mask cannot be switched off or pinned: switch the mask layer off instead."

/** A step's mask as a `set-mask` change gives it, or null when it has none. */
function stepMaskOf(step: PipelineStep): StepMask | null {
  if (step.mask === undefined) return null
  return step.kind === PipelineStepKind.MaskLayer
    ? asStepMask(step.mask)
    : step.mask
}

/** The step with `mask` as its mask, or with none for null. */
function withStepMask(step: PipelineStep, mask: StepMask | null): PipelineStep {
  if (step.kind === PipelineStepKind.MaskLayer) {
    if (mask === null) throw new InvalidChangeError(MASK_LAYER_NEEDS_MASK)
    if (!mask.enabled || mask.pinned)
      throw new InvalidChangeError(MASK_LAYER_MASK_ONLY)
    return { ...step, mask: maskOf(mask) }
  }
  const { mask: _previous, ...unmasked } = step
  return mask === null ? unmasked : { ...unmasked, mask }
}

const NO_MASK_TO_PAINT = 'That step has no mask to paint.'
const PIN_TO_PAINT =
  'Pin that mask to the canvas to paint it: it follows a layer whose size is only known once it is drawn.'

/** The step and its mask as a `set-mask` gives it, refused when it has no mask. */
function requireMasked(
  pipeline: Pipeline,
  stepId: string,
): { step: PipelineStep; mask: StepMask } {
  const { step } = requireStep(pipeline, stepId)
  const mask = stepMaskOf(step)
  if (mask === null) throw new InvalidChangeError(NO_MASK_TO_PAINT)
  return { step, mask }
}

/** The step with one more brush stroke on its mask's painting, refused when the mask cannot take it. */
function withMaskStroke(
  { step, mask }: { step: PipelineStep; mask: StepMask },
  stroke: Stroke,
): PipelineStep {
  const problem = maskStrokeProblem(stroke)
  if (problem !== undefined) throw new InvalidChangeError(problem)
  if (!mask.pinned && isPlacedStep(step) && !isPixelLayer(step))
    throw new InvalidChangeError(PIN_TO_PAINT)
  const painted = paintedMask(maskOf(mask), stroke.id)
  return withStepMask(step, {
    ...painted,
    enabled: mask.enabled,
    pinned: mask.pinned,
  })
}

function requireContainer(
  pipeline: Pipeline,
  stepId: string,
): StepLocation & { step: ContainerStep } {
  const found = findStep(pipeline, stepId)
  if (found === undefined || !isContainerStep(found.step)) {
    throw new InvalidChangeError(
      'That group or embedded document layer is no longer in the pipeline.',
    )
  }
  return { ...found, step: found.step }
}

/** Checks that `step` can go in the list `parentId` names, or at the top when that is undefined. */
function requireDestination(
  pipeline: Pipeline,
  step: PipelineStep,
  parentId: string | undefined,
): void {
  const problem = placementProblem(pipeline, step, parentId)
  if (problem !== undefined) throw new InvalidChangeError(problem)
}

/** The change that gives an AI step its settings back, keyed by its own tool so each tool's settings stay with it. */
function settingsInverse(
  stepId: string,
  step: Extract<PipelineStep, { kind: typeof PipelineStepKind.Ai }>,
): DocumentChange {
  switch (step.tool) {
    case AiToolId.Upscale:
      return {
        type: 'set-settings',
        stepId,
        tool: step.tool,
        settings: step.settings,
      }
    case AiToolId.Denoise:
      return {
        type: 'set-settings',
        stepId,
        tool: step.tool,
        settings: step.settings,
      }
    case AiToolId.FaceRestore:
      return {
        type: 'set-settings',
        stepId,
        tool: step.tool,
        settings: step.settings,
      }
    case AiToolId.Colourise:
      return {
        type: 'set-settings',
        stepId,
        tool: step.tool,
        settings: step.settings,
      }
    case AiToolId.Deblur:
      return {
        type: 'set-settings',
        stepId,
        tool: step.tool,
        settings: step.settings,
      }
    case AiToolId.LowLight:
      return {
        type: 'set-settings',
        stepId,
        tool: step.tool,
        settings: step.settings,
      }
  }
}

function inverseOf(pipeline: Pipeline, change: DocumentChange): DocumentChange {
  switch (change.type) {
    case 'add-step':
      return { type: 'remove-step', stepId: change.step.id }
    case 'remove-step': {
      const { step, index, parentId } = requireStep(pipeline, change.stepId)
      return { type: 'add-step', step, index, parentId }
    }
    case 'move-step': {
      const { index, parentId } = requireStep(pipeline, change.stepId)
      return { type: 'move-step', stepId: change.stepId, to: index, parentId }
    }
    case 'group-steps':
      return { type: 'ungroup', stepId: change.group.id }
    case 'ungroup':
      return {
        type: 'group-steps',
        group: requireContainer(pipeline, change.stepId).step,
      }
    case 'set-options': {
      const { step } = requireStep(pipeline, change.stepId)
      if (step.kind !== PipelineStepKind.Sharp) throw wrongKind()
      return {
        type: 'set-options',
        stepId: change.stepId,
        options: step.options,
      }
    }
    case 'set-settings': {
      const { step } = requireStep(pipeline, change.stepId)
      if (step.kind !== PipelineStepKind.Ai) throw wrongKind()
      return settingsInverse(change.stepId, step)
    }
    case 'set-portrait-focus': {
      const step = requirePortraitFocus(pipeline, change.stepId)
      return { ...change, settings: step.settings }
    }
    case 'set-portrait-depth': {
      const step = requirePortraitFocus(pipeline, change.stepId)
      return { ...change, depth: step.depth ?? null }
    }
    case 'set-lut': {
      const step = requireLut(pipeline, change.stepId)
      return { ...change, lutId: step.lutId ?? null, input: step.input }
    }
    case 'set-layer': {
      const { step } = requireStep(pipeline, change.stepId)
      if (!hasPlacement(step)) throw wrongKind()
      return {
        type: 'set-layer',
        stepId: change.stepId,
        settings: layerSettingsOf(step),
      }
    }
    case 'set-fill':
      return {
        type: 'set-fill',
        stepId: change.stepId,
        fill: requireFillLayer(pipeline, change.stepId).fill,
      }
    case 'set-embedded':
      return {
        type: 'restore-step',
        step: requireContainer(pipeline, change.stepId).step,
      }
    case 'set-image': {
      const { step } = requireStep(pipeline, change.stepId)
      if (!isLayerStep(step) || layerKind(step).withImage === undefined) {
        throw wrongKind()
      }
      return {
        type: 'set-image',
        stepId: change.stepId,
        sourceId: layerKind(step).sourceIds(step)[0] ?? null,
      }
    }
    case 'set-enabled': {
      const { step } = requireStep(pipeline, change.stepId)
      return {
        type: 'set-enabled',
        stepId: change.stepId,
        enabled: step.enabled,
      }
    }
    case 'set-blend': {
      const { step } = requireStep(pipeline, change.stepId)
      if (
        step.kind !== PipelineStepKind.Sharp &&
        step.kind !== PipelineStepKind.Lut
      )
        throw wrongKind()
      return {
        type: 'set-blend',
        stepId: change.stepId,
        blend: step.blend ?? null,
      }
    }
    case 'set-canvas':
      return { type: 'set-canvas', canvas: pipeline.canvas }
    case 'reset-step':
      return {
        type: 'restore-step',
        step: requireStep(pipeline, change.stepId).step,
      }
    case 'restore-step':
      return {
        type: 'restore-step',
        step: requireStep(pipeline, change.step.id).step,
      }
    case 'convert-step':
      return {
        type: 'restore-layer',
        step: requireUsedLayer(pipeline, change.step.id),
      }
    case 'restore-layer':
      return {
        type: 'convert-step',
        step: requireEmbedded(pipeline, change.step.id),
      }
    case 'mask-from-selection':
      return {
        type: 'restore-step',
        step: requirePaintable(pipeline, change.stepId),
      }
    case 'add-stroke':
    case 'set-painting':
    case 'clear-painting':
      return {
        type: 'set-painting',
        stepId: change.stepId,
        painting: requirePaintable(pipeline, change.stepId).painting ?? null,
      }
    case 'set-selection':
      return {
        type: 'set-selection',
        stepId: change.stepId,
        selection: requirePaintable(pipeline, change.stepId).selection ?? null,
      }
    case 'set-mask':
      return {
        type: 'set-mask',
        stepId: change.stepId,
        mask: stepMaskOf(requireStep(pipeline, change.stepId).step),
      }
    case 'add-mask-stroke':
      return {
        type: 'set-mask',
        stepId: change.stepId,
        mask: requireMasked(pipeline, change.stepId).mask,
      }
    case 'set-masks':
      return {
        type: 'set-masks',
        masks: change.masks.map(({ stepId }) => ({
          stepId,
          mask: stepMaskOf(requireStep(pipeline, stepId).step),
        })),
      }
    case 'set-clipped': {
      const { step } = requireStep(pipeline, change.stepId)
      return {
        type: 'set-clipped',
        stepId: change.stepId,
        clipped: step.clipped === true,
      }
    }
    case 'rename-step': {
      const { step } = requireStep(pipeline, change.stepId)
      return {
        type: 'rename-step',
        stepId: change.stepId,
        name: step.name ?? '',
      }
    }
  }
}

/** The Portrait focus step `stepId`. */
function requirePortraitFocus(
  pipeline: Pipeline,
  stepId: string,
): PortraitFocusStep {
  const { step } = requireStep(pipeline, stepId)
  if (step.kind !== PipelineStepKind.PortraitFocus) throw wrongKind()
  return step
}

/** The document layer or workflow layer `stepId`: one that uses another item. */
function requireLut(pipeline: Pipeline, stepId: string): LutStep {
  const { step } = requireStep(pipeline, stepId)
  if (step.kind !== PipelineStepKind.Lut) throw wrongKind()
  return step
}

function requireUsedLayer(pipeline: Pipeline, stepId: string): LayerStep {
  const { step } = requireStep(pipeline, stepId)
  if (!isLayerStep(step) || layerKind(step).uses(step) === undefined) {
    throw new InvalidChangeError(
      'Only a document layer or a workflow layer can be converted.',
    )
  }
  return step
}

/** The pixel layer `stepId`, the only kind of step that can be painted (decision 5 of the painting to-do). */
function requirePaintable(pipeline: Pipeline, stepId: string): PixelLayerStep {
  const { step } = requireStep(pipeline, stepId)
  if (!isPixelLayer(step)) throw new InvalidChangeError(ONLY_PIXEL_LAYERS_PAINT)
  return step
}

const SELECTION_CHANGED =
  'The selection changed while the stroke was painted. Paint it again.'
const NOTHING_TO_DELETE = 'Select an area to delete first.'

/** The layer with `painting`, or with none when it is null. */
function withPainting(
  step: PixelLayerStep,
  painting: Painting | null,
): PixelLayerStep {
  const { painting: _previous, ...unpainted } = step
  return painting === null ? unpainted : { ...unpainted, painting }
}

/** The painting after one more stroke: the stroke is the newest, after the ones before it, and it reads what they read and `sources` too. */
function paintedWith(
  step: PixelLayerStep,
  strokeId: string,
  sources: ReadonlyArray<string> = [],
): Painting {
  const read = [...new Set([...(step.painting?.sources ?? []), ...sources])]
  return {
    head: strokeId,
    count: (step.painting?.count ?? 0) + 1,
    ...(read.length === 0 ? {} : { sources: read }),
  }
}

/** The layer with a mask made from its selection, replacing any it had (masks decision 26); it then has no selection. */
function maskFromSelection(
  step: PixelLayerStep,
  hide: boolean,
): PixelLayerStep {
  const { selection, ...unselected } = step
  if (selection === undefined)
    throw new InvalidChangeError('Select an area first.')
  return { ...unselected, mask: asStepMask(selectionMask(selection, hide)) }
}

function requireEmbedded(
  pipeline: Pipeline,
  stepId: string,
): EmbeddedDocumentStep {
  const { step } = requireStep(pipeline, stepId)
  if (step.kind !== PipelineStepKind.EmbeddedDocument) throw wrongKind()
  return step
}

function requireFillLayer(pipeline: Pipeline, stepId: string): FillLayerStep {
  const { step } = requireStep(pipeline, stepId)
  if (!isFillLayer(step)) throw wrongKind()
  return step
}

/** The fill checked against the layer's kind: a gradient for a gradient layer, a colour for a colour layer. */
function fillFor(step: FillLayerStep, fill: Fill): FillLayerStep {
  const parsed = isGradientLayer(step)
    ? GradientFillSchema.safeParse(fill)
    : ColourFillSchema.safeParse(fill)
  if (!parsed.success) {
    throw new InvalidChangeError(
      isGradientLayer(step)
        ? `A gradient layer needs a gradient: ${writtenIssueMessage(parsed.error, 'its type, ends and colour stops')}.`
        : `A colour layer needs a colour: ${writtenIssueMessage(parsed.error, 'one colour')}.`,
    )
  }
  return { ...step, fill: parsed.data } as FillLayerStep
}

function wrongKind(): InvalidChangeError {
  return new InvalidChangeError('That step does not have those settings.')
}

type Placed = LayerStep | EmbeddedDocumentStep

/** Layers and embedded document layers are placed on the picture with the layer settings. */
function hasPlacement(step: PipelineStep): step is Placed {
  return isLayerStep(step) || step.kind === PipelineStepKind.EmbeddedDocument
}

/**
 * Wraps the steps `group` lists in the container. They must be in one list,
 * next to each other and in the order the pipeline has them, so the picture
 * is made in the same order as before.
 */
function groupSteps(pipeline: Pipeline, group: ContainerStep): Pipeline {
  const [first] = group.steps
  if (first === undefined) {
    throw new InvalidChangeError('Choose at least one step to group.')
  }
  if (findStep(pipeline, group.id) !== undefined) {
    throw new InvalidChangeError('That group is already in the pipeline.')
  }
  const parentId = findStep(pipeline, first.id)?.parentId
  const places = group.steps.map((member) => {
    const found = findStep(pipeline, member.id)
    if (found === undefined || found.parentId !== parentId) {
      throw new InvalidChangeError(
        'Group steps that are in the same list, next to each other.',
      )
    }
    return found.index
  })
  const start = places[0] ?? 0
  const inOrder = places.every((place, position) => place === start + position)
  if (!inOrder) {
    throw new InvalidChangeError(
      'Group steps that are next to each other, in the order they are in.',
    )
  }
  requireDestination(pipeline, group, parentId)
  let next = pipeline
  for (const member of group.steps) next = removeStep(next, member.id)
  return insertStep(next, group, start, parentId)
}

/** Takes the steps out of a container and puts them where it was. */
function ungroup(pipeline: Pipeline, stepId: string): Pipeline {
  const { step, index, parentId } = requireContainer(pipeline, stepId)
  let next = removeStep(pipeline, stepId)
  for (const [offset, member] of step.steps.entries()) {
    requireDestination(next, member, parentId)
    next = insertStep(next, member, index + offset, parentId)
  }
  return next
}

/** A group as an embedded document layer, placed with the default settings, or an embedded document layer as a group, its placement dropped. */
function setEmbedded(
  pipeline: Pipeline,
  stepId: string,
  embedded: boolean,
): Pipeline {
  const { step, parentId } = requireContainer(pipeline, stepId)
  const { id, enabled, name } = step
  const named = name === undefined ? {} : { name }
  if (!embedded) {
    const steps: PipelineStep[] = [...step.steps]
    if (steps.some(holdsEmbedded)) {
      throw new InvalidChangeError(GROUP_HOLDS_NO_EMBEDDED)
    }
    return replaceStep(pipeline, {
      id,
      kind: PipelineStepKind.Group,
      enabled,
      ...named,
      steps: steps.filter(isGroupMember),
    })
  }
  if (step.kind === PipelineStepKind.EmbeddedDocument) return pipeline
  const holder =
    parentId === undefined ? undefined : findStep(pipeline, parentId)?.step
  if (holder?.kind === PipelineStepKind.Group) {
    throw new InvalidChangeError(GROUP_HOLDS_NO_EMBEDDED)
  }
  const placed: EmbeddedDocumentStep = {
    id,
    kind: PipelineStepKind.EmbeddedDocument,
    enabled,
    ...named,
    ...DEFAULT_LAYER_SETTINGS,
    steps: [...step.steps],
  }
  return replaceStep(pipeline, placed)
}

function applyUnchecked(pipeline: Pipeline, change: DocumentChange): Pipeline {
  switch (change.type) {
    case 'add-step':
      if (findStep(pipeline, change.step.id) !== undefined) {
        throw new InvalidChangeError('That step is already in the pipeline.')
      }
      requireDestination(pipeline, change.step, change.parentId)
      return insertStep(pipeline, change.step, change.index, change.parentId)
    case 'remove-step':
      requireStep(pipeline, change.stepId)
      return removeStep(pipeline, change.stepId)
    case 'move-step': {
      const { step } = requireStep(pipeline, change.stepId)
      requireDestination(pipeline, step, change.parentId)
      return moveStep(pipeline, change.stepId, change.to, change.parentId)
    }
    case 'group-steps':
      return groupSteps(pipeline, change.group)
    case 'ungroup':
      return ungroup(pipeline, change.stepId)
    case 'set-options': {
      const { step } = requireStep(pipeline, change.stepId)
      if (step.kind !== PipelineStepKind.Sharp) throw wrongKind()
      return replaceStep(pipeline, { ...step, options: change.options })
    }
    case 'set-settings': {
      const { step } = requireStep(pipeline, change.stepId)
      if (step.kind !== PipelineStepKind.Ai || step.tool !== change.tool) {
        throw wrongKind()
      }
      return replaceStep(
        pipeline,
        PipelineStepSchema.parse({
          ...step,
          tool: change.tool,
          settings: change.settings,
        }),
      )
    }
    case 'set-portrait-focus':
      return replaceStep(pipeline, {
        ...requirePortraitFocus(pipeline, change.stepId),
        settings: change.settings,
      })
    case 'set-lut': {
      const { lutId: _previous, ...step } = requireLut(pipeline, change.stepId)
      const { lutId, input } = change
      return replaceStep(
        pipeline,
        lutId === null ? { ...step, input } : { ...step, lutId, input },
      )
    }
    case 'set-portrait-depth': {
      const { depth: _previous, ...step } = requirePortraitFocus(
        pipeline,
        change.stepId,
      )
      return replaceStep(
        pipeline,
        change.depth === null ? step : { ...step, depth: change.depth },
      )
    }
    case 'set-layer': {
      const { step } = requireStep(pipeline, change.stepId)
      if (!hasPlacement(step)) throw wrongKind()
      return replaceStep(pipeline, { ...step, ...change.settings })
    }
    case 'set-fill':
      return replaceStep(
        pipeline,
        fillFor(requireFillLayer(pipeline, change.stepId), change.fill),
      )
    case 'set-embedded':
      return setEmbedded(pipeline, change.stepId, change.embedded)
    case 'set-image': {
      const { step } = requireStep(pipeline, change.stepId)
      if (!isLayerStep(step)) throw wrongKind()
      const { withImage } = layerKind(step)
      if (withImage === undefined) throw wrongKind()
      return replaceStep(
        pipeline,
        withImage(step, change.sourceId ?? undefined),
      )
    }
    case 'set-enabled':
      requireStep(pipeline, change.stepId)
      return setStepEnabled(pipeline, change.stepId, change.enabled)
    case 'set-blend': {
      const { step } = requireStep(pipeline, change.stepId)
      const blendable =
        step.kind === PipelineStepKind.Lut ||
        (step.kind === PipelineStepKind.Sharp && supportsBlend(step.op))
      if (!blendable) {
        throw new InvalidChangeError(
          'Only filters, colour tools and LUTs can have a blend.',
        )
      }
      const { blend: _previous, ...unblended } = step
      const { blend } = change
      if (blend === null || isDefaultBlend(blend)) {
        return replaceStep(pipeline, unblended)
      }
      return replaceStep(pipeline, { ...unblended, blend })
    }
    case 'set-canvas':
      return { ...pipeline, canvas: change.canvas }
    case 'reset-step': {
      const { step } = requireStep(pipeline, change.stepId)
      const reset = resetStep(pipeline, step, change)
      if (reset === undefined) {
        throw new InvalidChangeError(
          'Resetting an AI step needs the settings its tool starts with.',
        )
      }
      return replaceStep(pipeline, reset)
    }
    case 'convert-step':
      requireUsedLayer(pipeline, change.step.id)
      return replaceStep(pipeline, change.step)
    case 'restore-layer':
      requireEmbedded(pipeline, change.step.id)
      if (layerKind(change.step).uses(change.step) === undefined) {
        throw wrongKind()
      }
      return replaceStep(pipeline, change.step)
    case 'restore-step': {
      const { step } = requireStep(pipeline, change.step.id)
      const containers = isContainerStep(step) && isContainerStep(change.step)
      if (step.kind !== change.step.kind && !containers) throw wrongKind()
      return replaceStep(pipeline, change.step)
    }
    case 'add-stroke': {
      const step = requirePaintable(pipeline, change.stepId)
      if (change.stroke.tool === 'clear' && step.selection === undefined) {
        throw new InvalidChangeError(NOTHING_TO_DELETE)
      }
      if (!sameJson(change.stroke.selection ?? null, step.selection ?? null)) {
        throw new InvalidChangeError(SELECTION_CHANGED)
      }
      return replaceStep(
        pipeline,
        withPainting(
          step,
          paintedWith(step, change.stroke.id, strokeSourceIds(change.stroke)),
        ),
      )
    }
    case 'add-mask-stroke':
      return replaceStep(
        pipeline,
        withMaskStroke(requireMasked(pipeline, change.stepId), change.stroke),
      )
    case 'mask-from-selection':
      return replaceStep(
        pipeline,
        maskFromSelection(
          requirePaintable(pipeline, change.stepId),
          change.hide,
        ),
      )
    case 'set-painting':
      return replaceStep(
        pipeline,
        withPainting(
          requirePaintable(pipeline, change.stepId),
          change.painting,
        ),
      )
    case 'clear-painting':
      return replaceStep(
        pipeline,
        withPainting(requirePaintable(pipeline, change.stepId), null),
      )
    case 'set-selection': {
      const { selection: _previous, ...unselected } = requirePaintable(
        pipeline,
        change.stepId,
      )
      return replaceStep(
        pipeline,
        change.selection === null
          ? unselected
          : { ...unselected, selection: change.selection },
      )
    }
    case 'set-mask':
      return replaceStep(
        pipeline,
        withStepMask(requireStep(pipeline, change.stepId).step, change.mask),
      )
    case 'set-masks': {
      const named = new Set(change.masks.map(({ stepId }) => stepId))
      if (named.size !== change.masks.length)
        throw new InvalidChangeError('Name each step once.')
      let next = pipeline
      for (const { stepId, mask } of change.masks)
        next = replaceStep(
          next,
          withStepMask(requireStep(next, stepId).step, mask),
        )
      return next
    }
    case 'set-clipped':
      return replaceStep(
        pipeline,
        withClipped(requireStep(pipeline, change.stepId), change.clipped),
      )
    case 'rename-step': {
      const { step } = requireStep(pipeline, change.stepId)
      const name = change.name.trim()
      if (name.length > MAX_STEP_NAME_LENGTH) {
        throw new InvalidChangeError(
          `Use ${MAX_STEP_NAME_LENGTH} characters or fewer for a name.`,
        )
      }
      if (name !== '') return replaceStep(pipeline, { ...step, name })
      const { name: _previous, ...unnamed } = step
      return replaceStep(pipeline, unnamed)
    }
  }
}

/** Applies a change, checking that the result is still a valid Pipeline. Used for redo and undo too. */
export function applyChange(
  pipeline: Pipeline,
  change: DocumentChange,
): Pipeline {
  if (change.type === 'remove-step' || change.type === 'set-enabled') {
    const kept = inputLayerKeptProblem(pipeline, change)
    if (kept !== undefined) throw new InvalidChangeError(kept)
  }
  const next = applyUnchecked(pipeline, change)
  const counted = inputLayerCountProblem(pipeline, next)
  if (counted !== undefined) throw new InvalidChangeError(counted)
  const checked = PipelineSchema.safeParse(next)
  if (!checked.success) {
    throw new InvalidChangeError(
      writtenIssueMessage(checked.error, 'That change is not valid.'),
      { cause: checked.error },
    )
  }
  return checked.data
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * The new Pipeline and the History patch for a change, or null when the change
 * leaves the Pipeline as it was, so nothing is recorded.
 */
export function planChange(
  pipeline: Pipeline,
  change: DocumentChange,
): { pipeline: Pipeline; patch: HistoryPatch } | null {
  const inverse = inverseOf(pipeline, change)
  const next = applyChange(pipeline, change)
  if (sameJson(next, PipelineSchema.parse(pipeline))) return null
  return { pipeline: next, patch: { forward: recorded(next, change), inverse } }
}

/** The change as the Edit history keeps it: a stroke as the painting it makes, since the stroke itself is stored beside the document. */
function recorded(next: Pipeline, change: DocumentChange): DocumentChange {
  if (change.type === 'add-mask-stroke')
    return {
      type: 'set-mask',
      stepId: change.stepId,
      mask: requireMasked(next, change.stepId).mask,
    }
  if (change.type !== 'add-stroke') return change
  return {
    type: 'set-painting',
    stepId: change.stepId,
    painting: requirePaintable(next, change.stepId).painting ?? null,
  }
}

/** The stroke a change adds, which has to be stored with it; undefined for every other change. */
export function addedStroke(change: DocumentChange): Stroke | undefined {
  return change.type === 'add-stroke' || change.type === 'add-mask-stroke'
    ? change.stroke
    : undefined
}
