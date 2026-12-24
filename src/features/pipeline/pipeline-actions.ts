import type { LutInput } from '@/features/luts/lut-lookup'
import { usedBySession } from '@/features/pipeline/pipeline-session'
import { applyEdit, loadDocument } from '@/features/pipeline/pipeline-sync'
import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import type { Mask, StepMask } from '@/features/masks/mask'
import type { DocumentChange } from '@/features/pipeline/document-change'
import type { LayerSettings } from '@/features/pipeline/layer'
import { supportsBlend } from '@/features/pipeline/step-blend'
import type { StepBlend } from '@/features/pipeline/step-blend'
import {
  PipelineStepKind,
  firstPixelLayer,
  copyStep,
  createGroupStep,
  createMaskLayerStep,
  findStep,
  groupableSteps,
  isContainerStep,
  leafSteps,
  placeAfter,
} from '@/features/pipeline/pipeline'
import type {
  AiStep,
  Pipeline,
  PipelineStep,
  SharpStep,
} from '@/features/pipeline/pipeline'
import {
  createColourLayerStep,
  createGradientLayerStep,
  isFillLayer,
} from '@/features/pipeline/fill-layer-kinds'
import type { Fill } from '@/features/pipeline/fill-layer-kinds'
import {
  createPixelLayerStep,
  isPixelLayer,
  isLayerStep,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import { Tool, useUiStore } from '@/store/ui-store'
import {
  currentPipeline,
  documentSession,
  usePipelineStore,
} from '@/store/pipeline-store'
import type { AiContent } from '@/features/ai/ai-tools'
import type { PortraitFocusSettings } from '@/features/portrait-focus/portrait-focus'
import { errorMessage } from '@/lib/error-message'

const OPEN_FAILED = 'That image could not be opened.'
export const GROUPING_NEEDS_STEPS =
  'Pick steps that are next to each other in one list, none of them an embedded document layer.'

type SharpOptions = SharpStep['options']

function addStepAt(
  documentId: string,
  step: PipelineStep,
  index: number,
  parentId?: string,
): Promise<void> {
  const sent = applyEdit(documentId, {
    type: 'add-step',
    step,
    index,
    ...(parentId === undefined ? {} : { parentId }),
  })
  const ui = useUiStore.getState()
  ui.selectStep(documentId, step.id)
  ui.setItemExpanded(documentId, true)
  ui.setActiveTool(Tool.Options)
  return sent
}

/** Adds a step after `afterId` (at the end by default), selects it and shows its options, as one undoable change; settles once the change is sent. After a step in a group or an embedded document layer it goes in that list; after a container, after the whole container. Where the list cannot hold the step (an embedded document layer in a group), it goes after the nearest container that can. */
export function addStepAfter(
  documentId: string,
  step: PipelineStep,
  afterId?: string,
): Promise<void> {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  if (!pipeline) return Promise.resolve()
  const { index, parentId } = placeAfter(pipeline, step, afterId)
  return addStepAt(documentId, step, index, parentId)
}

export function deleteStep(documentId: string, stepId: string): void {
  void applyEdit(documentId, { type: 'remove-step', stepId })
  const ui = useUiStore.getState()
  if (ui.selectedSteps[documentId] === stepId) {
    ui.selectStep(documentId, undefined)
  }
}

/** Moves a step to `index` in the order the steps have once it is taken out, at the top level or, with `parentId`, inside that group or embedded document layer. */
export function reorderStep(
  documentId: string,
  stepId: string,
  index: number,
  parentId?: string,
): void {
  void applyEdit(documentId, {
    type: 'move-step',
    stepId,
    to: index,
    ...(parentId === undefined ? {} : { parentId }),
  })
}

/** Puts the steps in a new group, as one undoable change, and selects the group. The steps must be next to each other in one list, none an embedded document layer; returns why they cannot be grouped, or nothing when the change was made. */
export function groupSteps(
  documentId: string,
  stepIds: ReadonlyArray<string>,
): string | undefined {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  if (!pipeline) return undefined
  const members = groupableSteps(pipeline, stepIds)
  if (members === undefined) return GROUPING_NEEDS_STEPS
  const group = createGroupStep(members.steps)
  void applyEdit(documentId, { type: 'group-steps', group })
  const ui = useUiStore.getState()
  ui.selectStep(documentId, group.id)
  ui.setItemExpanded(documentId, true)
  return undefined
}

/** Takes the steps out of a group or an embedded document layer, leaving them where it was, as one undoable change. */
export function ungroupSteps(documentId: string, groupId: string): void {
  void applyEdit(documentId, { type: 'ungroup', stepId: groupId })
  const ui = useUiStore.getState()
  if (ui.selectedSteps[documentId] === groupId) {
    ui.selectStep(documentId, undefined)
  }
}

export function setStepOn(
  documentId: string,
  stepId: string,
  enabled: boolean,
): void {
  void applyEdit(documentId, { type: 'set-enabled', stepId, enabled })
}

/** Clips a step to the step below it, or takes the clip away (masks decision 14). */
export function setStepClipped(
  documentId: string,
  stepId: string,
  clipped: boolean,
): void {
  void applyEdit(documentId, { type: 'set-clipped', stepId, clipped })
}

function stepOf(documentId: string, stepId: string): PipelineStep | undefined {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  return pipeline ? findStep(pipeline, stepId)?.step : undefined
}

/**
 * Puts a copy of a step on top of another document's steps, as one undoable
 * change to that document; the step stays where it was. The copy has an id of
 * its own. Returns why it could not be done, or nothing when it was.
 */
export async function copyStepToDocument(
  fromId: string,
  stepId: string,
  toId: string,
): Promise<string | undefined> {
  if (fromId === toId) return undefined
  const step = stepOf(fromId, stepId)
  if (!step) return undefined
  try {
    await loadDocument(toId)
  } catch (caught) {
    return errorMessage(caught, OPEN_FAILED)
  }
  const pipelines = usePipelineStore.getState()
  const steps = currentPipeline(pipelines, toId)?.steps
  if (!steps) return undefined
  pipelines.clearSessionError(toId)
  for (const used of usedBySession(pipelines.sessions[fromId])) {
    pipelines.nameUsed(toId, used)
  }
  useUiStore.getState().setItemExpanded(toId, true)
  await applyEdit(toId, {
    type: 'add-step',
    step: copyStep(step),
    index: steps.length,
  })
  return documentSession(usePipelineStore.getState(), toId)?.error
}

/** Adds a pixel layer for `sourceId` just after the selected step, on top of it (on top of everything when none is selected), as one undoable change. */
export function insertImage(documentId: string, sourceId: string): void {
  addStepAfter(
    documentId,
    createPixelLayerStep(sourceId),
    useUiStore.getState().selectedSteps[documentId],
  )
}

/** Adds an empty pixel layer in the same place, as one undoable change. It keeps its settings and draws nothing until it is given an image. */
export function addEmptyPixelLayer(documentId: string): void {
  addStepAfter(
    documentId,
    createPixelLayerStep(),
    useUiStore.getState().selectedSteps[documentId],
  )
}

/** Adds a gradient layer, black to white from left to right, after the selected step, as one undoable change (fill layers section 1). */
export function addGradientLayer(documentId: string): void {
  addStepAfter(
    documentId,
    createGradientLayerStep(),
    useUiStore.getState().selectedSteps[documentId],
  )
}

/** Adds a black colour layer after the selected step, as one undoable change (fill layers section 2). */
export function addColourLayer(documentId: string): void {
  addStepAfter(
    documentId,
    createColourLayerStep(),
    useUiStore.getState().selectedSteps[documentId],
  )
}

/** Sets what a fill layer draws, as one undoable change; nothing if the step is gone or is not a fill layer. */
export function setLayerFill(
  documentId: string,
  stepId: string,
  fill: Fill,
): void {
  const step = stepOf(documentId, stepId)
  if (step === undefined || !isFillLayer(step)) return
  void applyEdit(documentId, { type: 'set-fill', stepId, fill })
}

/** Adds a mask layer that shows everything in the same place, as one undoable change (decision 2 of the masks to-do). */
export function addMaskLayer(documentId: string): void {
  addStepAfter(
    documentId,
    createMaskLayerStep(REVEAL_ALL),
    useUiStore.getState().selectedSteps[documentId],
  )
}

/** Sets a mask layer's mask, as one undoable change. */
export function setStepMask(
  documentId: string,
  stepId: string,
  mask: Mask,
): void {
  applyStepChange(documentId, {
    type: 'set-mask',
    stepId,
    mask: asStepMask(mask),
  })
}

/** Sets a step's own mask, or deletes it with null, as one change (masks decisions 3, 5 and 7). */
export function setOwnMask(
  documentId: string,
  stepId: string,
  mask: StepMask | null,
): void {
  applyStepChange(documentId, { type: 'set-mask', stepId, mask })
}

/** The step that replacing an image changes: the selected layer, or else the first layer that is on and has an image, or the first layer. */
function replaceTarget(
  pipeline: Pipeline,
  selectedId: string | undefined,
): string | undefined {
  const selected =
    selectedId === undefined ? undefined : findStep(pipeline, selectedId)?.step
  if (
    selected !== undefined &&
    isLayerStep(selected) &&
    layerKind(selected).withImage !== undefined
  ) {
    return selected.id
  }
  return (firstPixelLayer(pipeline) ?? leafSteps(pipeline).find(isPixelLayer))
    ?.id
}

/** Makes the selected layer use `sourceId` instead (filling it if it is empty), or the first layer with an image when another kind of step is selected, as one undoable change. */
export function replaceImage(documentId: string, sourceId: string): void {
  const pipeline = currentPipeline(usePipelineStore.getState(), documentId)
  if (!pipeline) return
  const stepId = replaceTarget(
    pipeline,
    useUiStore.getState().selectedSteps[documentId],
  )
  if (stepId !== undefined) setStepImage(documentId, stepId, sourceId)
}

/** Sets the options of a Sharp step, as one undoable change; nothing if the step is gone. */
export function setSharpOptions(
  documentId: string,
  stepId: string,
  options: SharpOptions,
): void {
  if (stepOf(documentId, stepId)?.kind !== PipelineStepKind.Sharp) return
  void applyEdit(documentId, { type: 'set-options', stepId, options })
}

/** Makes a layer use another image, or with null takes its image away, as one undoable change; nothing if the step is gone or is not a layer. */
export function setStepImage(
  documentId: string,
  stepId: string,
  sourceId: string | null,
): void {
  const step = stepOf(documentId, stepId)
  if (step === undefined || !isLayerStep(step)) return
  void applyEdit(documentId, { type: 'set-image', stepId, sourceId })
}

/** Gives a step a name, or with an empty one takes it away, as one undoable change; nothing if the step is gone. */
export function renameStep(
  documentId: string,
  stepId: string,
  name: string,
): void {
  if (stepOf(documentId, stepId) === undefined) return
  void applyEdit(documentId, { type: 'rename-step', stepId, name })
}

/** Sets how the result of a filter or colour step is blended with the picture before it (the defaults take the blend away), as one undoable change; nothing if the step is gone or cannot have one. */
export function setStepBlend(
  documentId: string,
  stepId: string,
  blend: StepBlend,
): void {
  const step = stepOf(documentId, stepId)
  const blendable =
    step?.kind === PipelineStepKind.Lut ||
    (step?.kind === PipelineStepKind.Sharp && supportsBlend(step.op))
  if (!blendable) return
  void applyEdit(documentId, { type: 'set-blend', stepId, blend })
}

/** Sets how a layer or an embedded document layer is drawn on the picture, as one undoable change; nothing if the step is gone or is neither. */
export function setLayerSettings(
  documentId: string,
  stepId: string,
  settings: LayerSettings,
): void {
  const step = stepOf(documentId, stepId)
  if (step === undefined) return
  const placed =
    isLayerStep(step) || step.kind === PipelineStepKind.EmbeddedDocument
  if (!placed) return
  void applyEdit(documentId, { type: 'set-layer', stepId, settings })
}

/** Makes a group an embedded document layer, or one a group again, as one undoable change; nothing if the step is gone or holds no steps. */
export function setEmbedded(
  documentId: string,
  stepId: string,
  embedded: boolean,
): void {
  const step = stepOf(documentId, stepId)
  if (step === undefined || !isContainerStep(step)) return
  void applyEdit(documentId, { type: 'set-embedded', stepId, embedded })
}

/** Sets a Portrait focus step's focus, blur strength and depth of field, as one undoable change; nothing if the step is gone. */
export function setPortraitFocus(
  documentId: string,
  stepId: string,
  settings: PortraitFocusSettings,
): void {
  if (stepOf(documentId, stepId)?.kind !== PipelineStepKind.PortraitFocus)
    return
  void applyEdit(documentId, { type: 'set-portrait-focus', stepId, settings })
}

/** Sets a LUT step's LUT and the colour space it expects, as one undoable change; nothing if the step is gone. */
export function setLut(
  documentId: string,
  stepId: string,
  lutId: string | null,
  input: LutInput,
): void {
  if (stepOf(documentId, stepId)?.kind !== PipelineStepKind.Lut) return
  void applyEdit(documentId, { type: 'set-lut', stepId, lutId, input })
}

/** Sets the settings of an AI step, as one undoable change; nothing if the step is gone. */
export function setAiSettings(
  documentId: string,
  stepId: string,
  content: AiContent<AiStep>,
): void {
  if (stepOf(documentId, stepId)?.kind !== PipelineStepKind.Ai) return
  const change: DocumentChange = { type: 'set-settings', stepId, ...content }
  void applyEdit(documentId, change)
}

/** Applies a change to one step that a shared control built, such as a reset, as one undoable change; nothing if the step is gone. */
export function applyStepChange(
  documentId: string,
  change: DocumentChange,
): void {
  if ('stepId' in change && stepOf(documentId, change.stepId) === undefined) {
    return
  }
  void applyEdit(documentId, change)
}
