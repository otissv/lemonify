import {
  COLOUR_LAYER_KIND,
  DOCUMENT_LAYER_KIND,
  GRADIENT_LAYER_KIND,
  PIXEL_LAYER_KIND,
  INPUT_LAYER_KIND,
  WORKFLOW_LAYER_KIND,
  isPixelLayer,
  isInputLayer,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import type {
  PixelLayerStep,
  InputLayerStep,
  LayerStep,
} from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type {
  AiStep,
  EmbeddedDocumentStep,
  GroupMember,
  GroupStep,
  LeafStep,
  LutStep,
  MaskLayerStep,
  PipelineStep,
  PortraitFocusStep,
  SharpStep,
} from '@/features/pipeline/pipeline'
import { unpaintedMask } from '@/features/masks/mask'

/** Where a copied step goes: a document, or a workflow. */
export const CopyTarget = {
  Document: 'document',
  Workflow: 'workflow',
} as const
export type CopyTarget = (typeof CopyTarget)[keyof typeof CopyTarget]

/** What the caller decides while copying a pipeline into a new document or workflow. */
export interface CopyContext {
  target: CopyTarget
  /** The image a layer keeps in the copy (for a workflow layer, the one for its workflow's input layer; for an input layer copied into a document, the one it shows): its own, another, or none (undefined). */
  layerImage(layer: LayerStep): string | undefined
}

type CopyRule<Step> = (step: Step, context: CopyContext) => Step

/** How a step of one kind is copied into a document and into a workflow. */
export interface StepKindDefinition<Step> {
  copy: Record<CopyTarget, CopyRule<Step>>
}

function newId<Step extends { id: string }>(step: Step): Step {
  return { ...step, id: crypto.randomUUID() }
}

function asIs<Step extends { id: string }>(): Record<
  CopyTarget,
  CopyRule<Step>
> {
  return { [CopyTarget.Document]: newId, [CopyTarget.Workflow]: newId }
}

/** A copy of a layer with a new id, drawing the image the context gives it when its kind draws one. A workflow cannot be painted (decision 6 of the painting to-do), so a pixel layer copied into one leaves its painting behind. */
function copyLayer(step: LayerStep, context: CopyContext): LayerStep {
  const { withImage } = layerKind(step)
  if (withImage === undefined) return newId(step)
  const copied = withImage(step, context.layerImage(step))
  if (context.target === CopyTarget.Workflow && isPixelLayer(copied)) {
    const { painting: _left, ...unpainted } = copied
    return newId(unpainted)
  }
  return newId(copied)
}

/** The input layer as a pixel layer of a document, drawing the image the context gives it (decision 4 of the input layer to-do, document from a workflow). */
function inputAsPixelLayer(
  { kind: _kind, ...layer }: InputLayerStep,
  context: CopyContext,
): PixelLayerStep {
  const sourceId = context.layerImage({ ...layer, kind: INPUT_LAYER_KIND })
  return {
    ...layer,
    id: crypto.randomUUID(),
    kind: PIXEL_LAYER_KIND,
    ...(sourceId === undefined ? {} : { sourceId }),
  }
}

/** A workflow keeps its input layer; a document has none, so there it becomes a pixel layer. */
const INPUT_LAYER_COPY: StepKindDefinition<LayerStep> = {
  copy: {
    [CopyTarget.Document]: (step, context) =>
      isInputLayer(step) ? inputAsPixelLayer(step, context) : newId(step),
    [CopyTarget.Workflow]: newId,
  },
}

/** A workflow cannot be painted (decision 6 of the painting to-do), so a mask layer copied into one leaves its mask's painting behind. */
const MASK_LAYER_COPY: StepKindDefinition<MaskLayerStep> = {
  copy: {
    [CopyTarget.Document]: newId,
    [CopyTarget.Workflow]: (step) => ({
      ...newId(step),
      mask: unpaintedMask(step.mask),
    }),
  },
}

/** Every kind of step that is not a container, by its `kind`. Groups and embedded document layers are copied with what they hold. */
const LAYER_COPY: StepKindDefinition<LayerStep> = {
  copy: { [CopyTarget.Document]: copyLayer, [CopyTarget.Workflow]: copyLayer },
}

/** Every kind of step that is not a container, by its `kind`. Groups and embedded document layers are copied with what they hold. A layer keeps the image the context gives it; a document layer and a workflow layer keep using what they use. */
export const STEP_KINDS: {
  [PipelineStepKind.Sharp]: StepKindDefinition<SharpStep>
  [PipelineStepKind.Ai]: StepKindDefinition<AiStep>
  [PipelineStepKind.MaskLayer]: StepKindDefinition<MaskLayerStep>
  [PipelineStepKind.PortraitFocus]: StepKindDefinition<PortraitFocusStep>
  [PipelineStepKind.Lut]: StepKindDefinition<LutStep>
  [PIXEL_LAYER_KIND]: StepKindDefinition<LayerStep>
  [INPUT_LAYER_KIND]: StepKindDefinition<LayerStep>
  [DOCUMENT_LAYER_KIND]: StepKindDefinition<LayerStep>
  [WORKFLOW_LAYER_KIND]: StepKindDefinition<LayerStep>
  [GRADIENT_LAYER_KIND]: StepKindDefinition<LayerStep>
  [COLOUR_LAYER_KIND]: StepKindDefinition<LayerStep>
} = {
  [PipelineStepKind.Sharp]: { copy: asIs() },
  [PipelineStepKind.Ai]: { copy: asIs() },
  [PipelineStepKind.MaskLayer]: MASK_LAYER_COPY,
  [PipelineStepKind.PortraitFocus]: { copy: asIs() },
  [PipelineStepKind.Lut]: { copy: asIs() },
  [PIXEL_LAYER_KIND]: LAYER_COPY,
  [INPUT_LAYER_KIND]: INPUT_LAYER_COPY,
  [DOCUMENT_LAYER_KIND]: LAYER_COPY,
  [WORKFLOW_LAYER_KIND]: LAYER_COPY,
  [GRADIENT_LAYER_KIND]: LAYER_COPY,
  [COLOUR_LAYER_KIND]: LAYER_COPY,
}

function copyLeaf(step: LeafStep, context: CopyContext): LeafStep {
  const { target } = context
  switch (step.kind) {
    case PipelineStepKind.Sharp:
      return STEP_KINDS[PipelineStepKind.Sharp].copy[target](step, context)
    case PipelineStepKind.Ai:
      return STEP_KINDS[PipelineStepKind.Ai].copy[target](step, context)
    case PipelineStepKind.MaskLayer:
      return STEP_KINDS[PipelineStepKind.MaskLayer].copy[target](step, context)
    case PipelineStepKind.PortraitFocus:
      return STEP_KINDS[PipelineStepKind.PortraitFocus].copy[target](
        step,
        context,
      )
    case PipelineStepKind.Lut:
      return STEP_KINDS[PipelineStepKind.Lut].copy[target](step, context)
    default:
      return STEP_KINDS[step.kind].copy[target](step, context)
  }
}

function copyMember(step: GroupMember, context: CopyContext): GroupMember {
  return step.kind === PipelineStepKind.Group
    ? copyGroup(step, context)
    : copyLeaf(step, context)
}

/** Whether the target takes a step of this kind: a workflow takes no Portrait focus step (AI tools decision 29), whose depth fits only its own picture. */
function takes(step: PipelineStep, context: CopyContext): boolean {
  return !(
    step.kind === PipelineStepKind.PortraitFocus &&
    context.target === CopyTarget.Workflow
  )
}

function copyGroup(group: GroupStep, context: CopyContext): GroupStep {
  const steps: GroupMember[] = []
  for (const member of group.steps)
    if (takes(member, context)) steps.push(copyMember(member, context))
  return { ...newId(group), steps }
}

function copyEmbedded(
  embedded: EmbeddedDocumentStep,
  context: CopyContext,
): EmbeddedDocumentStep {
  return { ...newId(embedded), steps: copyStepsInto(embedded.steps, context) }
}

/** The step copied by its kind's rule under a new id; a container is copied with everything in it. */
export function copyStepInto(
  step: PipelineStep,
  context: CopyContext,
): PipelineStep {
  if (step.kind === PipelineStepKind.Group) return copyGroup(step, context)
  if (step.kind === PipelineStepKind.EmbeddedDocument) {
    return copyEmbedded(step, context)
  }
  return copyLeaf(step, context)
}

/** The steps, in order, each copied by its kind's rule into the target. */
export function copyStepsInto(
  steps: ReadonlyArray<PipelineStep>,
  context: CopyContext,
): PipelineStep[] {
  const copied: PipelineStep[] = []
  for (const step of steps)
    if (takes(step, context)) copied.push(copyStepInto(step, context))
  return copied
}
