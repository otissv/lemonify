import type { QueryClient } from '@tanstack/react-query'

import type { AiCatalogues } from '@/features/ai/ai-defaults'
import type { ImageOpener } from '@/features/app/image-opener'
import { canRedoNow, canUndoNow } from '@/features/pipeline/pipeline-session'
import { redoEdit, undoEdit } from '@/features/pipeline/pipeline-sync'
import { Page, actionById } from '@/features/keybindings/actions'
import {
  childSteps,
  findStep,
  groupableSteps,
  hasEdits,
  isContainerStep,
  leafSteps,
} from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'
import {
  addEmptyPixelLayer,
  addColourLayer,
  addGradientLayer,
  addMaskLayer,
  deleteStep,
  groupSteps,
  reorderStep,
  setStepOn,
  ungroupSteps,
} from '@/features/pipeline/pipeline-actions'
import { isLayerStep, layerKind } from '@/features/pipeline/layer-kinds'
import {
  canRemoveStep,
  canSwitchOff,
} from '@/features/pipeline/input-layer-rules'
import type { UsedItem } from '@/features/pipeline/layer-kinds'
import { convertLayer } from '@/features/create-from/convert-layer'
import {
  afterSelected,
  selectedContainer,
} from '@/features/create-from/create-from-request'
import { askForUsedLayer } from '@/features/create-from/add-used-layer'
import { addTool } from '@/features/tools/add-tool'
import { PAN_STEPS, panDistance } from '@/features/viewport/pan-step'
import { viewportActionsFor } from '@/features/viewport/use-viewport'
import { CANVAS_SELECTION } from '@/features/workflows/workflow-selection'
import { LAYER_TOOLS } from '@/features/layer-tools/document-layer-tools'
import {
  SELECT_ACTIONS,
  canRunSelectAction,
  isSelectAction,
  runSelectAction,
} from '@/features/painting/selection-actions'
import {
  layerTargetOf,
  layerToolsFor,
  targetToolIds,
} from '@/features/layer-tools/layer-target'
import {
  layerToolById,
  layerToolGroupById,
  nextToolOf,
  shownToolOf,
} from '@/features/layer-tools/layer-tool'
import type { LayerToolEntry } from '@/features/layer-tools/layer-tool'
import type { LayerTarget } from '@/features/layer-tools/layer-target'
import { MASK_ACTIONS } from '@/features/masks/mask-action-ids'
import { layerToolActionOf } from '@/features/layer-tools/layer-tool-groups'
import type { LayerToolAction } from '@/features/layer-tools/layer-tool-groups'
import { SidePanelTab, Tool, useUiStore } from '@/store/ui-store'
import type { VisitedKind } from '@/features/documents/visit-trail'
import {
  currentPipeline,
  documentSession,
  usePipelineStore,
  workflowSession,
} from '@/store/pipeline-store'

/** What an action needs from the page it runs on. */
export interface ActionContext {
  /** What this tab has read from the server. */
  queryClient: QueryClient
  /** The kind of page, which decides the actions that apply on it. */
  page: Page
  /** The document on screen; none on pages without one. */
  documentId: string | undefined
  /** What the AI tools offer; known on a document's page. Actions that add an AI tool need it. */
  catalogues: AiCatalogues | undefined
  opener: ImageOpener
  /** Closes the document and moves to the one before it, or home. */
  closeDocument: (documentId: string) => void
  /** Goes to the library page. */
  showLibrary: () => void
  /** Goes to the LUTs page. */
  showLuts: () => void
  /** Goes to the document or workflow last visited, or the newest. */
  showLastVisit: (kind: VisitedKind) => void
}

const PANELS: Readonly<Record<string, Tool>> = {
  'panel.tools': Tool.Tools,
  'panel.options': Tool.Options,
  'panel.export': Tool.Export,
  'panel.results': Tool.Results,
  'panel.document': Tool.Document,
  'panel.navigator': Tool.Navigator,
}

type Snapshot = {
  documentId: string
  hasSession: boolean
  pipeline: Pipeline | undefined
  selectedId: string | undefined
  marked: ReadonlyArray<string>
}

function snapshot(documentId: string): Snapshot {
  const pipelines = usePipelineStore.getState()
  const ui = useUiStore.getState()
  return {
    documentId,
    hasSession: pipelines.sessions[documentId] !== undefined,
    pipeline: currentPipeline(pipelines, documentId),
    selectedId: ui.selectedSteps[documentId],
    marked: ui.markedSteps[documentId] ?? [],
  }
}

type Place = {
  step: PipelineStep
  siblings: ReadonlyArray<PipelineStep>
  index: number
  parentId?: string
}

function placeOf(
  pipeline: Pipeline | undefined,
  id: string | undefined,
): Place | undefined {
  if (pipeline === undefined || id === undefined) return undefined
  const found = findStep(pipeline, id)
  if (found === undefined) return undefined
  const siblings = childSteps(pipeline, found.parentId)
  if (siblings === undefined) return undefined
  return { ...found, siblings }
}

/** Every step in the order the sidebar lists them: each container, then the steps in it, at any depth. */
function listedStepIds(steps: ReadonlyArray<PipelineStep>): string[] {
  const ids: string[] = []
  for (const step of steps) {
    ids.push(step.id)
    if (isContainerStep(step)) ids.push(...listedStepIds(step.steps))
  }
  return ids
}

/** A document layer or a workflow layer, which uses another item. */
function usesAnotherItem(step: PipelineStep): boolean {
  return isLayerStep(step) && layerKind(step).uses(step) !== undefined
}

function hasLayer(pipeline: Pipeline | undefined): boolean {
  if (pipeline === undefined) return false
  return leafSteps(pipeline).some(isLayerStep)
}

function canMoveStep(place: Place | undefined, direction: -1 | 1): boolean {
  if (place === undefined) return false
  const target = place.index + direction
  return target >= 0 && target < place.siblings.length
}

function stepKeyEnabled(id: string, now: Snapshot): boolean {
  const place = placeOf(now.pipeline, now.selectedId)
  switch (id) {
    case 'step.group':
      return (
        now.pipeline !== undefined &&
        groupableSteps(now.pipeline, now.marked) !== undefined
      )
    case 'step.ungroup':
      return place !== undefined && isContainerStep(place.step)
    case 'step.convertToEmbedded':
      return place !== undefined && usesAnotherItem(place.step)
    case 'step.delete':
      return (
        canRunSelectAction(SELECT_ACTIONS.delete, now.documentId) ||
        (place !== undefined && canRemoveStep(place.step))
      )
    case 'step.toggle':
      return (
        place !== undefined && (canSwitchOff(place.step) || !place.step.enabled)
      )
    case 'step.moveUp':
      return canMoveStep(place, -1)
    case 'step.moveDown':
      return canMoveStep(place, 1)
    default:
      return now.pipeline !== undefined && now.pipeline.steps.length > 0
  }
}

function documentEnabled(id: string, now: Snapshot): boolean {
  const { documentId, pipeline } = now
  const pipelines = usePipelineStore.getState()
  const session = pipelines.sessions[documentId]
  const document = documentSession(pipelines, documentId)
  switch (id) {
    case 'edit.undo':
      return session !== undefined && canUndoNow(session)
    case 'edit.redo':
      return session !== undefined && canRedoNow(session)
    case 'file.exportImage':
    case 'file.exportDocument':
      return document !== undefined
    case 'file.newWorkflowFromDocument':
      return (
        pipeline !== undefined &&
        (document !== undefined || usedBySelected(now)?.kind === 'document')
      )
    case 'file.newDocumentFromWorkflow':
      return (
        pipeline !== undefined &&
        (workflowSession(pipelines, documentId) !== undefined ||
          usedBySelected(now)?.kind === 'workflow')
      )
    case 'edit.insertWorkflow':
    case 'edit.addDocumentLayer':
    case 'edit.addWorkflowLayer':
      return pipeline !== undefined
    case 'edit.replaceImage':
      return document !== undefined && hasLayer(pipeline)
    case 'edit.showOriginal':
      return document !== undefined && hasEdits(document.confirmed.pipeline)
    default:
      return true
  }
}

/** Whether the action can be done right now; a key that cannot do anything is left to the browser. */
export function canRunAction(id: string, context: ActionContext): boolean {
  const definition = actionById(id)
  if (definition === undefined) return false
  if (!definition.contexts.includes(context.page)) return false
  const { documentId, opener } = context
  switch (id) {
    case 'file.newDocument':
      return true
    case 'file.openImage':
      return !opener.opening
    case 'file.importDocument':
      return !opener.importing
    case 'file.openLibrary':
    case 'view.sidebar':
    case 'view.library':
    case 'view.luts':
    case 'view.editor':
    case 'view.workflow':
    case 'view.stepPreview':
    case 'view.runPanel':
    case 'help.shortcuts':
    case 'help.credits':
    case 'edit.aiTools':
      return true
  }
  if (documentId === undefined) return false
  const layerToolAction = layerToolActionOf(id)
  if (layerToolAction !== undefined)
    return canRunLayerToolAction(layerToolAction, documentId)
  if (
    id === MASK_ACTIONS.swapColours ||
    id === MASK_ACTIONS.resetColours ||
    id === MASK_ACTIONS.showAlone
  )
    return currentLayerTarget(documentId)?.kind === 'mask'
  const now = snapshot(documentId)
  if (definition.tool !== undefined) {
    if (!now.hasSession) return false
    const { kind } = definition.tool
    return (
      kind === 'sharp' || kind === 'lut' || context.catalogues !== undefined
    )
  }
  if (isSelectAction(id)) return canRunSelectAction(id, documentId)
  if (id.startsWith('step.')) return stepKeyEnabled(id, now)
  if (id in PAN_STEPS || id.startsWith('view.')) {
    return useUiStore.getState().viewFrames[documentId] !== undefined
  }
  return documentEnabled(id, now)
}

function runViewAction(id: string, documentId: string): void {
  const view = viewportActionsFor(documentId)
  const pan = PAN_STEPS[id]
  if (pan !== undefined) {
    const [dx, dy] = panDistance(pan)
    view.panBy(dx, dy)
    return
  }
  switch (id) {
    case 'view.zoomIn':
      view.zoomIn()
      return
    case 'view.zoomOut':
      view.zoomOut()
      return
    case 'view.fit':
      view.fit()
      return
    case 'view.actualSize':
      view.actualSize()
      return
    case 'view.screenSize':
      view.screenSize()
      return
  }
}

function selectNeighbour(now: Snapshot, direction: -1 | 1): void {
  if (now.pipeline === undefined) return
  const ids = listedStepIds(now.pipeline.steps)
  const at = now.selectedId === undefined ? -1 : ids.indexOf(now.selectedId)
  const fallback = direction === 1 ? 0 : ids.length - 1
  const next = at === -1 ? ids[fallback] : ids[at + direction]
  if (next === undefined) return
  useUiStore.getState().selectStep(now.documentId, next)
}

function runStepAction(
  id: string,
  now: Snapshot,
  { queryClient }: ActionContext,
): void {
  const { documentId } = now
  const place = placeOf(now.pipeline, now.selectedId)
  switch (id) {
    case 'step.group': {
      const problem = groupSteps(documentId, now.marked)
      if (problem !== undefined) useUiStore.getState().setLiveNotice(problem)
      return
    }
    case 'step.ungroup':
      if (place !== undefined) ungroupSteps(documentId, place.step.id)
      return
    case 'step.convertToEmbedded':
      if (place !== undefined) void convertLayer(documentId, place.step.id)
      return
    case 'step.delete':
      if (canRunSelectAction(SELECT_ACTIONS.delete, documentId))
        runSelectAction(queryClient, SELECT_ACTIONS.delete, documentId)
      else if (place !== undefined) deleteStep(documentId, place.step.id)
      return
    case 'step.toggle':
      if (place !== undefined) {
        setStepOn(documentId, place.step.id, !place.step.enabled)
      }
      return
    case 'step.moveUp':
    case 'step.moveDown':
      if (place === undefined) return
      reorderStep(
        documentId,
        place.step.id,
        place.index + (id === 'step.moveUp' ? -1 : 1),
        place.parentId,
      )
      return
    case 'step.selectUp':
      selectNeighbour(now, -1)
      return
    case 'step.selectDown':
      selectNeighbour(now, 1)
      return
  }
}

/** What the selected step uses, when it is a document layer or a workflow layer. */
function usedBySelected(now: Snapshot): UsedItem | undefined {
  const step = placeOf(now.pipeline, now.selectedId)?.step
  if (step === undefined || !isLayerStep(step)) return undefined
  return layerKind(step).uses(step)
}

/**
 * Opens the dialog that makes a new item from the one on screen, from its
 * selected group or embedded document layer, or, when a document layer or
 * workflow layer is selected, from the item it uses as if that were open: a
 * workflow layer's image is the new document's input image.
 */
function openCreateFrom(id: string, now: Snapshot): void {
  if (now.pipeline === undefined) return
  const used = usedBySelected(now)
  const store = useUiStore.getState()
  if (id === 'file.newWorkflowFromDocument' && used?.kind === 'document') {
    store.setCreateFrom({
      kind: 'workflow-from-document',
      documentId: used.documentId,
    })
    return
  }
  if (id === 'file.newDocumentFromWorkflow' && used?.kind === 'workflow') {
    store.setCreateFrom({
      kind: 'document-from-workflow',
      workflowId: used.workflowId,
      inputImage: used.sourceId ?? null,
    })
    return
  }
  const from = selectedContainer(now.pipeline, now.selectedId)
  useUiStore.getState().setCreateFrom(
    id === 'file.newWorkflowFromDocument'
      ? {
          kind: 'workflow-from-document',
          documentId: now.documentId,
          ...from,
        }
      : {
          kind: 'document-from-workflow',
          workflowId: now.documentId,
          ...from,
        },
  )
}

/** Where the canvas size is set: a document's Document panel, or a workflow's Canvas in Options. */
function showCanvasSize(id: string, page: Page): void {
  const store = useUiStore.getState()
  if (page === Page.Workflow) {
    store.selectInWorkflow(id, CANVAS_SELECTION)
    store.setActiveTool(Tool.Options)
    return
  }
  store.setActiveTool(Tool.Document)
}

function runDocumentAction(
  id: string,
  documentId: string,
  context: ActionContext,
): void {
  const store = useUiStore.getState()
  switch (id) {
    case 'edit.undo':
      void undoEdit(documentId)
      return
    case 'edit.redo':
      void redoEdit(documentId)
      return
    case 'edit.addPixelLayer':
      addEmptyPixelLayer(documentId)
      return
    case 'edit.addMaskLayer':
      addMaskLayer(documentId)
      return
    case 'edit.addGradientLayer':
      addGradientLayer(documentId)
      return
    case 'edit.addColourLayer':
      addColourLayer(documentId)
      return
    case 'edit.insertImage':
      context.opener.insertImage(documentId)
      return
    case 'edit.replaceImage':
      context.opener.replaceImage(documentId)
      return
    case 'edit.showOriginal':
      store.setShowOriginal(
        documentId,
        !(store.showOriginal[documentId] ?? false),
      )
      return
    case 'file.exportImage':
      store.setActiveTool(Tool.Export)
      return
    case 'file.exportDocument':
      void context.opener.exportDocument(documentId)
      return
    case 'file.close':
      context.closeDocument(documentId)
      return
    case 'edit.setCanvas':
      showCanvasSize(documentId, context.page)
      return
    case 'file.newWorkflowFromDocument':
    case 'file.newDocumentFromWorkflow':
      openCreateFrom(id, snapshot(documentId))
      return
    case 'edit.addDocumentLayer':
      askForUsedLayer(documentId, 'document')
      return
    case 'edit.addWorkflowLayer':
      askForUsedLayer(documentId, 'workflow')
      return
    case 'edit.insertWorkflow':
      store.setCreateFrom({
        kind: 'insert-workflow',
        documentId,
        ...afterSelected(store.selectedSteps[documentId]),
      })
      return
  }
  const panel = PANELS[id]
  if (panel !== undefined) store.setActiveTool(panel)
}

/** What the layer tools work on in the document now: the selected step or its mask (painting decision 26). */
function currentLayerTarget(documentId: string): LayerTarget | undefined {
  const now = snapshot(documentId)
  const step =
    now.pipeline === undefined || now.selectedId === undefined
      ? undefined
      : findStep(now.pipeline, now.selectedId)?.step
  const { maskPicked, quickMask } = useUiStore.getState()
  return layerTargetOf(
    step,
    maskPicked[documentId] ?? false,
    quickMask[documentId] ?? false,
  )
}

/** The layer tools that work on what is selected in the document now, a layer or its mask (painting decision 39). */
function currentLayerTools(documentId: string): LayerToolEntry[] {
  return layerToolsFor(
    LAYER_TOOLS,
    targetToolIds(currentLayerTarget(documentId)),
  )
}

/** Whether a layer tool key does anything now: only for a tool that works on what is selected. */
function canRunLayerToolAction(
  layerToolAction: LayerToolAction,
  documentId: string,
): boolean {
  const tools = currentLayerTools(documentId)
  if (layerToolAction.kind === 'tool')
    return layerToolById(tools, layerToolAction.toolId) !== undefined
  return layerToolGroupById(tools, layerToolAction.groupId) !== undefined
}

/** Picks a layer tool, keeping it picked when it already is, as a tool key does in any image editor; a group's next key moves its button on first. */
function runLayerToolAction(
  layerToolAction: LayerToolAction,
  documentId: string,
): void {
  const store = useUiStore.getState()
  if (layerToolAction.kind === 'tool') {
    store.pickLayerTool(layerToolAction.toolId)
    return
  }
  const group = layerToolGroupById(
    currentLayerTools(documentId),
    layerToolAction.groupId,
  )
  if (group === undefined) return
  const chosen = store.toolGroupChoices[group.id]
  if (layerToolAction.kind === 'group') {
    store.pickLayerTool(shownToolOf(group, chosen).id)
    return
  }
  const next = nextToolOf(group, chosen)
  store.chooseInToolGroup(group.id, next.id)
  store.pickLayerTool(next.id)
}

/** Does the action if it can be done now. Returns whether it was, so the key press is only taken from the browser when it did something. */
export function runAction(id: string, context: ActionContext): boolean {
  if (!canRunAction(id, context)) return false
  const definition = actionById(id)
  const store = useUiStore.getState()
  switch (id) {
    case 'file.newDocument':
      store.setNewDocumentOpen(true)
      return true
    case 'file.openImage':
      context.opener.openImage()
      return true
    case 'file.openLibrary':
      context.opener.openLibraryImage()
      return true
    case 'file.importDocument':
      context.opener.importDocument()
      return true
    case 'view.sidebar':
      store.setSidebarOpen(!store.sidebarOpen)
      return true
    case 'view.library':
      context.showLibrary()
      return true
    case 'view.luts':
      context.showLuts()
      return true
    case 'view.editor':
      context.showLastVisit('document')
      return true
    case 'view.workflow':
      context.showLastVisit('workflow')
      return true
    case 'view.stepPreview':
      store.toggleWorkflowSidePanel(SidePanelTab.Preview)
      return true
    case 'view.runPanel':
      store.toggleWorkflowSidePanel(SidePanelTab.Runs)
      return true
    case 'help.shortcuts':
      store.setShortcutsOpen(!store.shortcutsOpen)
      return true
    case 'help.credits':
      store.setCreditsOpen(true)
      return true
    case 'edit.aiTools':
      store.setAiToolsOpen(true)
      return true
  }
  const { documentId, catalogues } = context
  if (documentId === undefined || definition === undefined) return false
  if (definition.tool !== undefined) {
    const problem = addTool(documentId, definition.tool, catalogues ?? [])
    if (problem !== undefined) store.setLiveNotice(problem)
    return true
  }
  const layerToolAction = layerToolActionOf(id)
  if (layerToolAction !== undefined) {
    runLayerToolAction(layerToolAction, documentId)
    return true
  }
  if (id === MASK_ACTIONS.swapColours) {
    store.swapMaskColours()
    return true
  }
  if (id === MASK_ACTIONS.resetColours) {
    store.resetMaskColours()
    return true
  }
  if (id === MASK_ACTIONS.showAlone) {
    store.toggleMaskAlone(documentId)
    return true
  }
  if (isSelectAction(id)) {
    runSelectAction(context.queryClient, id, documentId)
    return true
  }
  const now = snapshot(documentId)
  if (id.startsWith('step.')) runStepAction(id, now, context)
  else if (id.startsWith('view.')) runViewAction(id, documentId)
  else runDocumentAction(id, documentId, context)
  return true
}
