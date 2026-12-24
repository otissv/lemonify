import {
  AiRunPlace,
  storedRunChoices,
  storedRunPlace,
} from '@/features/ai/ai-run-place'
import type { ToolRunChoice, ToolRunChoices } from '@/features/ai/ai-run-place'
import type { AiToolId } from '@/features/ai/ai-tools'
import type { MaskAddWay } from '@/features/masks/mask-add-ways'
import type { CreateFromRequest } from '@/features/create-from/create-from-request'
import {
  BrushSettingsSchema,
  BucketSettingsSchema,
  DEFAULT_BUCKET_SETTINGS,
  DEFAULT_GRADIENT_SETTINGS,
  GradientSettingsSchema,
  storedBucketSettings,
  storedGradientSettings,
  DEFAULT_ERASER_SETTINGS,
  EraserSettingsSchema,
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_CLONE_SETTINGS,
  DEFAULT_HEAL_SETTINGS,
  DEFAULT_SMUDGE_SETTINGS,
  DEFAULT_SHAPE_TOOL_SETTINGS,
  SampledSettingsSchema,
  SmudgeSettingsSchema,
  ShapeSettingsSchema,
  storedBrushSettings,
  storedCloneSettings,
  storedEraserSettings,
  storedHealSettings,
  storedSmudgeSettings,
  storedShapeToolSettings,
} from '@/features/painting/brush-settings'
import type {
  BrushSettings,
  BucketSettings,
  GradientSettings,
  EraserSettings,
  SampledSettings,
  SmudgeSettings,
  ShapeSettings,
  ShapeToolSettings,
} from '@/features/painting/brush-settings'
import type { ShapeKind } from '@/features/painting/shapes'
import {
  DEFAULT_MASK_TINT,
  MaskTintSchema,
  storedMaskTint,
} from '@/features/masks/mask-tint'
import type { MaskTint } from '@/features/masks/mask-tint'
import {
  DEFAULT_SELECT_SETTINGS,
  SelectSettingsSchema,
  storedSelectSettings,
} from '@/features/painting/select-settings'
import {
  DEFAULT_MASK_COLOURS,
  DEFAULT_MASK_PART_SETTINGS,
  MaskColoursSchema,
  MaskPartSettingsSchema,
} from '@/features/masks/mask-tool-settings'
import type {
  MaskColours,
  MaskPartSettings,
} from '@/features/masks/mask-tool-settings'
import type { SelectSettings } from '@/features/painting/select-settings'
import type {
  SelectAndMaskRequest,
  SelectionAmountRequest,
} from '@/features/painting/selection-amount'
import type { CloneSource } from '@/features/painting/clone-source'
import type { SampledTool } from '@/features/painting/sampled-strokes'
import { OverlayGuide } from '@/features/overlay/grid-guides'
import {
  DEFAULT_SIDEBAR_WIDTH,
  clampSidebarWidth,
} from '@/features/app/sidebar-width'
import type { StepViewPart } from '@/features/overlay/step-view'
import {
  DEFAULT_WORKFLOW_SIDE_PANEL_SHARE,
  clampSidePanelShare,
} from '@/features/workflows/side-panel-share'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { PersistStorage } from 'zustand/middleware'

import { closeInTrail, visitInTrail } from '@/features/documents/visit-trail'
import type { VisitTrail, VisitedItem } from '@/features/documents/visit-trail'
import type { ExportSettings } from '@/features/export/export-settings'
import { RealtimeStatus } from '@/features/realtime/realtime-client'
import type { PanelPosition } from '@/features/tools/panel-position'
import { initialViewport } from '@/features/viewport/viewport'
import type { ViewFrame, Viewport } from '@/features/viewport/viewport'
import {
  NO_SELECTION,
  stepSelection,
} from '@/features/workflows/workflow-selection'
import type {
  Selection,
  WorkflowFocus,
} from '@/features/workflows/workflow-selection'

export enum Tool {
  /** The browser of tools to add as steps. */
  Tools = 'tools',
  /** The options of the selected step. */
  Options = 'options',
  /** The options of the picked layer tool. */
  ToolOptions = 'tool-options',
  Export = 'export',
  /** The AI results and exports kept for the document. */
  Results = 'results',
  /** What the document is: its image, steps and dates. */
  Document = 'document',
  /** A small view of the whole picture, to move around it and zoom. */
  Navigator = 'navigator',
}

export const MAX_RECENT_UPSCALE_MODELS = 10
export const PREFERENCES_STORAGE_KEY = 'lemonify-preferences'

/** What the panel beside a workflow's diagram shows. */
export enum SidePanelTab {
  /** The large picture of the selected node. */
  Preview = 'preview',
  /** Starting runs and following them. */
  Runs = 'runs',
}

type Keyed<T> = Readonly<Record<string, T | undefined>>

interface UiStateData {
  /** The documents and workflows opened in this tab, oldest first; the last is on screen. */
  visitTrail: VisitTrail
  sidebarOpen: boolean
  /** The sidebar's width in pixels. Kept in this browser. */
  sidebarWidth: number
  /** Whether the sidebar's edge is being dragged, so it follows the pointer without sliding. Not saved. */
  sidebarResizing: boolean
  panelPosition: PanelPosition | null
  /** Whether the tools panel shows only its menu. Kept in this browser. */
  panelCollapsed: boolean
  /** The share of a workflow page's width, from 0 to 1, that the panel beside the diagram takes. Kept in this browser. */
  workflowSidePanelShare: number
  /** Whether a workflow page shows the panel beside the diagram. Not saved. */
  workflowSidePanelOpen: boolean
  /** Which tab of that panel is shown. Not saved. */
  workflowSidePanelTab: SidePanelTab
  activeTool: Tool
  /** The layer tool picked in the toolbar beside the canvas, by id; undefined when none is. Not saved. */
  layerTool: string | undefined
  recentUpscaleModels: ReadonlyArray<string>
  /** The lines drawn inside the box of a tool on the picture, such as extract. Kept in this browser. */
  overlayGuide: OverlayGuide
  /** The brush's settings. Kept in this browser. */
  brush: BrushSettings
  /** The eraser's settings, apart from the brush's. Kept in this browser. */
  eraser: EraserSettings
  /** The smudge's settings, apart from the other tools'. Kept in this browser. */
  smudge: SmudgeSettings
  /** Each shape tool's settings, apart from the other tools'. Kept in this browser. */
  shapes: ShapeToolSettings
  /** The gradient tool's settings. Kept in this browser. */
  gradient: GradientSettings
  /** The paint bucket's settings. Kept in this browser. */
  bucket: BucketSettings
  /** The selection tools' settings. Kept in this browser. */
  select: SelectSettings
  /** The greys a mask is painted with, the brush's and the eraser's (masks decision 10). Not saved. */
  maskColours: MaskColours
  /** The tint over what the mask being edited hides (masks decision 25). */
  maskTint: MaskTint
  /** How a shape or gradient drawn on a mask joins its list, and how strongly (masks decision 18). Not saved. */
  maskPart: MaskPartSettings
  /** The selection being feathered, grown or shrunk, whose amount is being asked for; none when nothing is. */
  selectionAmount: SelectionAmountRequest | undefined
  /** The layer whose selection Select and Mask is refining; none when it is closed. */
  selectAndMask: SelectAndMaskRequest | undefined
  /** The layer Color Range is selecting on by colour; none when it is closed. */
  colourRange: SelectAndMaskRequest | undefined
  /** The tool picked from each layer tool group last, by group id, which its toolbar button shows. Not saved. */
  toolGroupChoices: Readonly<Record<string, string>>
  /** The layer tool group whose menu of tools is open; undefined when none is. Not saved. */
  openToolGroup: string | undefined
  /** The clone's settings, apart from the other tools'. Kept in this browser. */
  clone: SampledSettings
  /** The heal's settings, apart from the other tools'. Kept in this browser. */
  heal: SampledSettings
  /** Where the clone and the heal each copy from, once set. Not saved. */
  sources: Readonly<Partial<Record<SampledTool, CloneSource>>>
  /** The tool whose "Set source" was pressed, whose next press on the canvas sets its source rather than drawing; undefined when none. Not saved. */
  pickingSource: SampledTool | undefined
  /** Whether a width and height chain keeps their proportion; one setting for every such pair. Kept in this browser. */
  keepProportions: boolean
  /** Whether the screen shows debugging information, such as the canvas's frame rate. Set from the page address with `debug=true` or `debug=false`, and kept in this browser. */
  debug: boolean
  /** Documents and workflows whose steps are listed in the sidebar. */
  expandedItems: Keyed<boolean>
  /** The step whose options are shown, by document or workflow. */
  selectedSteps: Keyed<string>
  /** Whether the selected step's mask was clicked in the sidebar, by document, so the layer tools work on the mask (painting decision 26). Not saved. */
  maskPicked: Keyed<boolean>
  /** The way of adding to the mask whose settings the mask's options show, by document (masks decision 20). Not saved. */
  maskAdding: Keyed<MaskAddWay | undefined>
  /** Whether Quick Mask is on in each document: the mask tools paint the selected pixel layer's selection (masks decision 13). Not saved. */
  quickMask: Keyed<boolean>
  /** Whether the canvas shows the mask being edited alone, as its greys, rather than tinted over the picture, by document (masks section 6). Not saved. */
  maskAlone: Keyed<boolean>
  /** The steps picked together for grouping, by document or workflow; the selected step is always among them when there are any. */
  markedSteps: Keyed<ReadonlyArray<string>>
  /** The part of a workflow other than a step that its options panel shows, by workflow id. Selecting a step clears it, and focusing it clears the selected step, so one thing is selected at a time. */
  workflowFocus: Keyed<WorkflowFocus>
  /** The input image chosen in each workflow's filmstrip, by workflow id. Not saved. */
  chosenInputs: Keyed<string>
  /** Groups drawn closed in the sidebar, by group id. Only about the screen: it is not saved. */
  collapsedGroups: Keyed<boolean>
  /** Tool categories open in the Tools list, by label, so they stay as left when the list is shown again. Not saved. */
  openToolGroups: Keyed<boolean>
  /** Documents shown as uploaded instead of as their edits make them. */
  showOriginal: Keyed<boolean>
  /** Which picture of the selected step the canvas shows, by document; the edit picture when not set. Selecting another step clears it. */
  stepViews: Keyed<StepViewPart>
  /** How far in each document's canvas is zoomed, and where. Not kept between visits to the app. */
  viewports: Keyed<Viewport>
  /** The canvas window and picture as last measured, by document, for whatever else shows the view. */
  viewFrames: Keyed<ViewFrame>
  exportSettings: Keyed<ExportSettings>
  /** How this tab's live connection is doing. */
  realtime: RealtimeStatus
  /** Something the person should know about a change made elsewhere, until they dismiss it. */
  liveNotice: string | undefined
  /** Whether the keyboard shortcuts dialog is showing. */
  shortcutsOpen: boolean
  /** Help > Credits (AI tools decision 8). */
  creditsOpen: boolean
  /** Account > Text in pictures: the script the User reads text in (AI tools decision 93). */
  textScriptOpen: boolean
  /** Account > API keys is open. */
  apiKeysOpen: boolean
  /** Account > Agents is open. */
  agentsOpen: boolean
  /** Account > Webhooks is open. */
  webhooksOpen: boolean
  /** Account > Activity is open. */
  activityOpen: boolean
  /** Edit > AI tools: where the AI tools run (AI tools decision 7). */
  aiToolsOpen: boolean
  /** Where the AI tools that can run in the browser run, unless a tool says otherwise; kept in this browser. */
  aiRunPlace: AiRunPlace
  /** Each tool's own switch; kept in this browser. */
  aiToolRunChoices: ToolRunChoices
  /** Whether the new document dialog is showing. */
  newDocumentOpen: boolean
  /** The new workflow or document being made from the one on screen; its dialog shows while it is set. */
  createFrom: CreateFromRequest | undefined
}

interface UiStateActions {
  setSidebarOpen: (open: boolean) => void
  setSidebarWidth: (width: number) => void
  setSidebarResizing: (resizing: boolean) => void
  setPanelPosition: (position: PanelPosition) => void
  setPanelCollapsed: (collapsed: boolean) => void
  setWorkflowSidePanelShare: (share: number) => void
  setWorkflowSidePanelOpen: (open: boolean) => void
  /** Opens the panel beside a workflow's diagram on `tab`. */
  showWorkflowSidePanel: (tab: SidePanelTab) => void
  /** Hides the panel when it shows `tab`; otherwise opens it on `tab`. */
  toggleWorkflowSidePanel: (tab: SidePanelTab) => void
  setActiveTool: (tool: Tool) => void
  /** Picks a layer tool and shows its options, or puts the picked one down when undefined. */
  pickLayerTool: (id: string | undefined) => void
  setOverlayGuide: (guide: OverlayGuide) => void
  /** Changes some of the brush's settings; they must be valid. */
  setBrush: (changes: Partial<BrushSettings>) => void
  /** Changes some of the eraser's settings; they must be valid. */
  setEraser: (changes: Partial<EraserSettings>) => void
  /** Changes some of the smudge's settings; they must be valid. */
  setSmudge: (changes: Partial<SmudgeSettings>) => void
  /** Changes some of a shape tool's settings; they must be valid. */
  setShape: (kind: ShapeKind, changes: Partial<ShapeSettings>) => void
  /** Changes some of the gradient tool's settings; they must be valid. */
  setGradient: (changes: Partial<GradientSettings>) => void
  /** Changes some of the paint bucket's settings; they must be valid. */
  setBucket: (changes: Partial<BucketSettings>) => void
  /** Changes some of the selection tools' settings; they must be valid. */
  setSelect: (changes: Partial<SelectSettings>) => void
  setMaskColours: (changes: Partial<MaskColours>) => void
  /** Swaps the mask's foreground and background greys, as X does in Photoshop. */
  swapMaskColours: () => void
  /** Puts the mask's greys back to black and white, as D does in Photoshop. */
  resetMaskColours: () => void
  setMaskPart: (changes: Partial<MaskPartSettings>) => void
  setSelectionAmount: (request: SelectionAmountRequest | undefined) => void
  setSelectAndMask: (request: SelectAndMaskRequest | undefined) => void
  setColourRange: (request: SelectAndMaskRequest | undefined) => void
  /** Remembers the tool picked from a layer tool group, which its button then shows. */
  chooseInToolGroup: (groupId: string, toolId: string) => void
  /** Opens a layer tool group's menu, or closes it when undefined. */
  setOpenToolGroup: (groupId: string | undefined) => void
  /** Changes some of the clone's settings; they must be valid. */
  setClone: (changes: Partial<SampledSettings>) => void
  /** Changes some of the heal's settings; they must be valid. */
  setHeal: (changes: Partial<SampledSettings>) => void
  /** Sets where a tool copies from, or forgets it when undefined, and ends picking it. */
  setSource: (tool: SampledTool, source: CloneSource | undefined) => void
  /** Has the tool's next press on the canvas set its source; undefined stops picking. */
  pickSourceFor: (tool: SampledTool | undefined) => void
  setDebug: (debug: boolean) => void
  setKeepProportions: (keep: boolean) => void
  setStepView: (documentId: string, part: StepViewPart) => void
  setShowOriginal: (documentId: string, show: boolean) => void
  setViewport: (documentId: string, viewport: Viewport) => void
  setViewFrame: (documentId: string, frame: ViewFrame) => void
  rememberUpscaleModel: (name: string) => void
  setItemExpanded: (id: string, expanded: boolean) => void
  selectStep: (id: string, stepId: string | undefined) => void
  /** Selects a step by clicking its mask in the sidebar, so the layer tools work on the mask. */
  pickMask: (id: string, stepId: string) => void
  openMaskAdding: (id: string, way: MaskAddWay) => void
  closeMaskAdding: (id: string) => void
  /** Turns Quick Mask on or off in a document. */
  toggleQuickMask: (id: string) => void
  /** Shows the mask being edited alone, or tinted over the picture, in a document. */
  setMaskAlone: (id: string, alone: boolean) => void
  setMaskTint: (tint: MaskTint) => void
  /** Switches between the mask alone and the mask tinted over the picture. */
  toggleMaskAlone: (id: string) => void
  /** Replaces the steps picked together. */
  markSteps: (id: string, stepIds: ReadonlyArray<string>) => void
  /** Chooses what a workflow's options show: a step, its canvas, inputs or output, or nothing. */
  selectInWorkflow: (workflowId: string, selection: Selection) => void
  /** Shows `sourceId` in the Input layer of the workflow's diagram pictures. */
  chooseInput: (workflowId: string, sourceId: string) => void
  setGroupCollapsed: (groupId: string, collapsed: boolean) => void
  setToolGroupOpen: (label: string, open: boolean) => void
  setExportSettings: (documentId: string, settings: ExportSettings) => void
  setRealtime: (status: RealtimeStatus) => void
  setLiveNotice: (notice: string | undefined) => void
  setShortcutsOpen: (open: boolean) => void
  setCreditsOpen: (open: boolean) => void
  setTextScriptOpen: (open: boolean) => void
  setApiKeysOpen: (open: boolean) => void
  setAgentsOpen: (open: boolean) => void
  setWebhooksOpen: (open: boolean) => void
  setActivityOpen: (open: boolean) => void
  setAiToolsOpen: (open: boolean) => void
  setAiRunPlace: (place: AiRunPlace) => void
  setToolRunChoice: (tool: AiToolId, choice: ToolRunChoice) => void
  setNewDocumentOpen: (open: boolean) => void
  setCreateFrom: (request: CreateFromRequest | undefined) => void
  visitItem: (item: VisitedItem) => void
  closeVisit: (id: string) => void
  /** Drops everything the screen remembers about a document or workflow. */
  forgetUi: (id: string) => void
}

export type UiState = UiStateData & UiStateActions

export const INITIAL_UI_STATE: Readonly<UiStateData> = {
  sidebarOpen: true,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  sidebarResizing: false,
  panelPosition: null,
  panelCollapsed: false,
  workflowSidePanelShare: DEFAULT_WORKFLOW_SIDE_PANEL_SHARE,
  workflowSidePanelOpen: true,
  workflowSidePanelTab: SidePanelTab.Preview,
  activeTool: Tool.Tools,
  layerTool: undefined,
  recentUpscaleModels: [],
  overlayGuide: OverlayGuide.None,
  brush: DEFAULT_BRUSH_SETTINGS,
  eraser: DEFAULT_ERASER_SETTINGS,
  smudge: DEFAULT_SMUDGE_SETTINGS,
  shapes: DEFAULT_SHAPE_TOOL_SETTINGS,
  gradient: DEFAULT_GRADIENT_SETTINGS,
  bucket: DEFAULT_BUCKET_SETTINGS,
  select: DEFAULT_SELECT_SETTINGS,
  maskColours: DEFAULT_MASK_COLOURS,
  maskTint: DEFAULT_MASK_TINT,
  maskPart: DEFAULT_MASK_PART_SETTINGS,
  selectionAmount: undefined,
  selectAndMask: undefined,
  colourRange: undefined,
  toolGroupChoices: {},
  openToolGroup: undefined,
  clone: DEFAULT_CLONE_SETTINGS,
  heal: DEFAULT_HEAL_SETTINGS,
  sources: {},
  pickingSource: undefined,
  debug: false,
  keepProportions: true,
  visitTrail: [],
  expandedItems: {},
  selectedSteps: {},
  maskPicked: {},
  maskAdding: {},
  quickMask: {},
  maskAlone: {},
  markedSteps: {},
  workflowFocus: {},
  chosenInputs: {},
  collapsedGroups: {},
  openToolGroups: {},
  showOriginal: {},
  stepViews: {},
  viewports: {},
  viewFrames: {},
  exportSettings: {},
  realtime: RealtimeStatus.Stopped,
  liveNotice: undefined,
  shortcutsOpen: false,
  creditsOpen: false,
  textScriptOpen: false,
  apiKeysOpen: false,
  agentsOpen: false,
  webhooksOpen: false,
  activityOpen: false,
  aiToolsOpen: false,
  aiRunPlace: AiRunPlace.Server,
  aiToolRunChoices: {},
  newDocumentOpen: false,
  createFrom: undefined,
}

/** What a workflow's options panel shows: its focused part, else its selected step, else nothing. */
export function workflowSelectionOf(
  state: Pick<UiStateData, 'workflowFocus' | 'selectedSteps'>,
  workflowId: string,
): Selection {
  const focus = state.workflowFocus[workflowId]
  if (focus !== undefined) return { kind: focus }
  const stepId = state.selectedSteps[workflowId]
  return stepId === undefined ? NO_SELECTION : stepSelection(stepId)
}

type StoredPreferences = Pick<
  UiStateData,
  | 'recentUpscaleModels'
  | 'overlayGuide'
  | 'sidebarWidth'
  | 'brush'
  | 'eraser'
  | 'smudge'
  | 'shapes'
  | 'gradient'
  | 'bucket'
  | 'select'
  | 'clone'
  | 'heal'
  | 'debug'
  | 'keepProportions'
  | 'panelCollapsed'
  | 'workflowSidePanelShare'
  | 'aiRunPlace'
  | 'aiToolRunChoices'
  | 'maskTint'
>

/** The stored preferences merged into the state, with a stored width or share that is out of range brought back into it and any other value that is not valid read as its default. */
function mergePreferences(persisted: unknown, current: UiState): UiState {
  if (typeof persisted !== 'object' || persisted === null) return current
  const stored: Partial<StoredPreferences> = persisted
  const width = stored.sidebarWidth
  return {
    ...current,
    ...stored,
    sidebarWidth:
      typeof width === 'number'
        ? clampSidebarWidth(width)
        : current.sidebarWidth,
    brush: storedBrushSettings(stored.brush),
    eraser: storedEraserSettings(stored.eraser),
    smudge: storedSmudgeSettings(stored.smudge),
    shapes: storedShapeToolSettings(stored.shapes),
    gradient: storedGradientSettings(stored.gradient),
    bucket: storedBucketSettings(stored.bucket),
    select: storedSelectSettings(stored.select),
    maskTint: storedMaskTint(stored.maskTint),
    clone: storedCloneSettings(stored.clone),
    heal: storedHealSettings(stored.heal),
    debug: stored.debug === true,
    keepProportions:
      typeof stored.keepProportions === 'boolean'
        ? stored.keepProportions
        : INITIAL_UI_STATE.keepProportions,
    panelCollapsed: stored.panelCollapsed === true,
    workflowSidePanelShare:
      typeof stored.workflowSidePanelShare === 'number'
        ? clampSidePanelShare(stored.workflowSidePanelShare)
        : INITIAL_UI_STATE.workflowSidePanelShare,
    aiRunPlace: storedRunPlace(stored.aiRunPlace),
    aiToolRunChoices: storedRunChoices(stored.aiToolRunChoices),
  }
}

function withRecent(
  recent: ReadonlyArray<string>,
  name: string,
): ReadonlyArray<string> {
  const others = recent.filter((model) => model !== name)
  return [name, ...others].slice(0, MAX_RECENT_UPSCALE_MODELS)
}

function without<T>(
  record: Keyed<T>,
  id: string,
): Record<string, T | undefined> {
  const { [id]: _removed, ...rest } = record
  return rest
}

const browserStorage = createJSONStorage<StoredPreferences>(() => localStorage)

/**
 * localStorage, but writes wait until the stored preferences have been read
 * back, so state set before then cannot overwrite them. There is no storage
 * during server rendering.
 */
const preferencesStorage: PersistStorage<StoredPreferences> = {
  getItem: (name) => browserStorage?.getItem(name) ?? null,
  setItem: (name, value) => {
    if (useUiStore.persist.hasHydrated()) browserStorage?.setItem(name, value)
  },
  removeItem: (name) => browserStorage?.removeItem(name),
}

/**
 * What the screen remembers: layout, tools, selections, zoom and the dialogs
 * that are open. Only the per-browser preferences in `StoredPreferences` are
 * kept in localStorage. Documents, workflows, their renders and the library
 * are in the other stores, and nothing is held in two of them. Rehydration is
 * skipped on creation so the server render and the first client render match;
 * `AppLayout` rehydrates on mount.
 */
/** The state once `stepId` is selected in document or workflow `id`, its mask picked (painting decision 26) or not. */
function stepSelected(
  state: Pick<
    UiStateData,
    | 'selectedSteps'
    | 'markedSteps'
    | 'workflowFocus'
    | 'stepViews'
    | 'maskPicked'
    | 'maskAdding'
  >,
  id: string,
  stepId: string | undefined,
  maskPicked: boolean,
): Partial<UiStateData> {
  const { selectedSteps, markedSteps, workflowFocus, stepViews } = state
  return {
    stepViews:
      selectedSteps[id] === stepId ? stepViews : without(stepViews, id),
    workflowFocus:
      stepId === undefined ? workflowFocus : without(workflowFocus, id),
    selectedSteps: { ...selectedSteps, [id]: stepId },
    markedSteps: { ...markedSteps, [id]: stepId === undefined ? [] : [stepId] },
    maskPicked: { ...state.maskPicked, [id]: maskPicked },
    maskAdding: { ...state.maskAdding, [id]: undefined },
  }
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      ...INITIAL_UI_STATE,
      setSidebarOpen: (sidebarOpen) => {
        set({ sidebarOpen })
      },
      setSidebarWidth: (width) => {
        set({ sidebarWidth: clampSidebarWidth(width) })
      },
      setSidebarResizing: (sidebarResizing) => {
        set({ sidebarResizing })
      },
      setPanelPosition: (panelPosition) => {
        set({ panelPosition })
      },
      setPanelCollapsed: (panelCollapsed) => {
        set({ panelCollapsed })
      },
      setWorkflowSidePanelShare: (share) => {
        set({ workflowSidePanelShare: clampSidePanelShare(share) })
      },
      setWorkflowSidePanelOpen: (workflowSidePanelOpen) => {
        set({ workflowSidePanelOpen })
      },
      showWorkflowSidePanel: (workflowSidePanelTab) => {
        set({ workflowSidePanelOpen: true, workflowSidePanelTab })
      },
      toggleWorkflowSidePanel: (tab) => {
        set(({ workflowSidePanelOpen, workflowSidePanelTab }) =>
          workflowSidePanelOpen && workflowSidePanelTab === tab
            ? { workflowSidePanelOpen: false }
            : { workflowSidePanelOpen: true, workflowSidePanelTab: tab },
        )
      },
      setActiveTool: (activeTool) => {
        set({ activeTool })
      },
      pickLayerTool: (layerTool) => {
        set(
          layerTool === undefined
            ? { layerTool }
            : { layerTool, activeTool: Tool.ToolOptions },
        )
      },
      setShowOriginal: (documentId, show) => {
        set(({ showOriginal }) => ({
          showOriginal: { ...showOriginal, [documentId]: show },
        }))
      },
      setViewport: (documentId, viewport) => {
        set(({ viewports }) => ({
          viewports: { ...viewports, [documentId]: viewport },
        }))
      },
      setViewFrame: (documentId, frame) => {
        set(({ viewFrames, viewports }) => ({
          viewFrames: { ...viewFrames, [documentId]: frame },
          viewports:
            viewports[documentId] === undefined
              ? { ...viewports, [documentId]: initialViewport(frame) }
              : viewports,
        }))
      },
      setBrush: (changes) => {
        set(({ brush }) => ({
          brush: BrushSettingsSchema.parse({ ...brush, ...changes }),
        }))
      },
      setEraser: (changes) => {
        set(({ eraser }) => ({
          eraser: EraserSettingsSchema.parse({ ...eraser, ...changes }),
        }))
      },
      setShape: (kind, changes) => {
        set(({ shapes }) => ({
          shapes: {
            ...shapes,
            [kind]: ShapeSettingsSchema.parse({ ...shapes[kind], ...changes }),
          },
        }))
      },
      setGradient: (changes) => {
        set(({ gradient }) => ({
          gradient: GradientSettingsSchema.parse({ ...gradient, ...changes }),
        }))
      },
      setSelect: (changes) => {
        set(({ select }) => ({
          select: SelectSettingsSchema.parse({ ...select, ...changes }),
        }))
      },
      setMaskColours: (changes) => {
        set(({ maskColours }) => ({
          maskColours: MaskColoursSchema.parse({ ...maskColours, ...changes }),
        }))
      },
      swapMaskColours: () => {
        set(({ maskColours }) => ({
          maskColours: {
            foreground: maskColours.background,
            background: maskColours.foreground,
          },
        }))
      },
      resetMaskColours: () => {
        set({ maskColours: DEFAULT_MASK_COLOURS })
      },
      setMaskTint: (maskTint) => {
        set({ maskTint: MaskTintSchema.parse(maskTint) })
      },
      setMaskPart: (changes) => {
        set(({ maskPart }) => ({
          maskPart: MaskPartSettingsSchema.parse({ ...maskPart, ...changes }),
        }))
      },
      setSelectionAmount: (selectionAmount) => {
        set({ selectionAmount })
      },
      setSelectAndMask: (selectAndMask) => {
        set({ selectAndMask })
      },
      setColourRange: (colourRange) => {
        set({ colourRange })
      },
      setBucket: (changes) => {
        set(({ bucket }) => ({
          bucket: BucketSettingsSchema.parse({ ...bucket, ...changes }),
        }))
      },
      chooseInToolGroup: (groupId, toolId) => {
        set(({ toolGroupChoices }) => ({
          toolGroupChoices: { ...toolGroupChoices, [groupId]: toolId },
        }))
      },
      setOpenToolGroup: (openToolGroup) => {
        set({ openToolGroup })
      },
      setSmudge: (changes) => {
        set(({ smudge }) => ({
          smudge: SmudgeSettingsSchema.parse({ ...smudge, ...changes }),
        }))
      },
      setClone: (changes) => {
        set(({ clone }) => ({
          clone: SampledSettingsSchema.parse({ ...clone, ...changes }),
        }))
      },
      setHeal: (changes) => {
        set(({ heal }) => ({
          heal: SampledSettingsSchema.parse({ ...heal, ...changes }),
        }))
      },
      setSource: (tool, source) => {
        set(({ sources }) => ({
          sources: { ...sources, [tool]: source },
          pickingSource: undefined,
        }))
      },
      pickSourceFor: (pickingSource) => {
        set({ pickingSource })
      },
      setDebug: (debug) => {
        set({ debug })
      },
      setKeepProportions: (keepProportions) => {
        set({ keepProportions })
      },
      setOverlayGuide: (overlayGuide) => {
        set({ overlayGuide })
      },
      rememberUpscaleModel: (name) => {
        set(({ recentUpscaleModels }) => ({
          recentUpscaleModels: withRecent(recentUpscaleModels, name),
        }))
      },
      setItemExpanded: (id, expanded) => {
        set(({ expandedItems }) => ({
          expandedItems: { ...expandedItems, [id]: expanded },
        }))
      },
      setStepView: (documentId, part) => {
        set(({ stepViews }) => ({
          stepViews: { ...stepViews, [documentId]: part },
        }))
      },
      toggleQuickMask: (id) => {
        set(({ quickMask }) => ({
          quickMask: { ...quickMask, [id]: quickMask[id] !== true },
        }))
      },
      setMaskAlone: (id, alone) => {
        set(({ maskAlone }) => ({ maskAlone: { ...maskAlone, [id]: alone } }))
      },
      toggleMaskAlone: (id) => {
        set(({ maskAlone }) => ({
          maskAlone: { ...maskAlone, [id]: maskAlone[id] !== true },
        }))
      },
      pickMask: (id, stepId) => {
        set((state) => stepSelected(state, id, stepId, true))
      },
      openMaskAdding: (id, way) => {
        set(({ maskAdding }) => ({ maskAdding: { ...maskAdding, [id]: way } }))
      },
      closeMaskAdding: (id) => {
        set(({ maskAdding }) => ({
          maskAdding: { ...maskAdding, [id]: undefined },
        }))
      },
      selectStep: (id, stepId) => {
        set((state) => stepSelected(state, id, stepId, false))
      },
      markSteps: (id, stepIds) => {
        set(({ markedSteps }) => ({
          markedSteps: { ...markedSteps, [id]: stepIds },
        }))
      },
      selectInWorkflow: (workflowId, selection) => {
        const stepId = selection.kind === 'step' ? selection.id : undefined
        const focus =
          selection.kind === 'step' || selection.kind === 'none'
            ? undefined
            : selection.kind
        set(({ workflowFocus, selectedSteps, markedSteps }) => ({
          workflowFocus: { ...workflowFocus, [workflowId]: focus },
          selectedSteps: { ...selectedSteps, [workflowId]: stepId },
          markedSteps: {
            ...markedSteps,
            [workflowId]: stepId === undefined ? [] : [stepId],
          },
        }))
      },
      chooseInput: (workflowId, sourceId) => {
        set(({ chosenInputs }) => ({
          chosenInputs: { ...chosenInputs, [workflowId]: sourceId },
        }))
      },
      setGroupCollapsed: (groupId, collapsed) => {
        set(({ collapsedGroups }) => ({
          collapsedGroups: { ...collapsedGroups, [groupId]: collapsed },
        }))
      },
      setToolGroupOpen: (label, open) => {
        set(({ openToolGroups }) => ({
          openToolGroups: { ...openToolGroups, [label]: open },
        }))
      },
      setExportSettings: (documentId, settings) => {
        set(({ exportSettings }) => ({
          exportSettings: { ...exportSettings, [documentId]: settings },
        }))
      },
      setRealtime: (realtime) => {
        set({ realtime })
      },
      setLiveNotice: (liveNotice) => {
        set({ liveNotice })
      },
      setCreditsOpen: (creditsOpen) => {
        set({ creditsOpen })
      },
      setTextScriptOpen: (textScriptOpen) => {
        set({ textScriptOpen })
      },
      setApiKeysOpen: (apiKeysOpen) => {
        set({ apiKeysOpen })
      },
      setAgentsOpen: (agentsOpen) => {
        set({ agentsOpen })
      },
      setWebhooksOpen: (webhooksOpen) => {
        set({ webhooksOpen })
      },
      setActivityOpen: (activityOpen) => {
        set({ activityOpen })
      },
      setAiToolsOpen: (aiToolsOpen) => {
        set({ aiToolsOpen })
      },
      setAiRunPlace: (aiRunPlace) => {
        set({ aiRunPlace })
      },
      setToolRunChoice: (tool, choice) => {
        set((state) => ({
          aiToolRunChoices: { ...state.aiToolRunChoices, [tool]: choice },
        }))
      },
      setShortcutsOpen: (shortcutsOpen) => {
        set({ shortcutsOpen })
      },
      setNewDocumentOpen: (newDocumentOpen) => {
        set({ newDocumentOpen })
      },
      setCreateFrom: (createFrom) => {
        set({ createFrom })
      },
      visitItem: (item) => {
        set(({ visitTrail }) => ({
          visitTrail: visitInTrail(visitTrail, item),
        }))
      },
      closeVisit: (id) => {
        set(({ visitTrail }) => ({ visitTrail: closeInTrail(visitTrail, id) }))
      },
      forgetUi: (id) => {
        set((state) => ({
          visitTrail: closeInTrail(state.visitTrail, id),
          expandedItems: without(state.expandedItems, id),
          selectedSteps: without(state.selectedSteps, id),
          markedSteps: without(state.markedSteps, id),
          workflowFocus: without(state.workflowFocus, id),
          chosenInputs: without(state.chosenInputs, id),
          showOriginal: without(state.showOriginal, id),
          stepViews: without(state.stepViews, id),
          viewports: without(state.viewports, id),
          viewFrames: without(state.viewFrames, id),
          exportSettings: without(state.exportSettings, id),
        }))
      },
    }),
    {
      name: PREFERENCES_STORAGE_KEY,
      storage: preferencesStorage,
      partialize: ({
        recentUpscaleModels,
        overlayGuide,
        sidebarWidth,
        brush,
        eraser,
        smudge,
        shapes,
        gradient,
        bucket,
        select,
        clone,
        heal,
        debug,
        keepProportions,
        panelCollapsed,
        workflowSidePanelShare,
        aiRunPlace,
        aiToolRunChoices,
        maskTint,
      }): StoredPreferences => ({
        recentUpscaleModels,
        overlayGuide,
        sidebarWidth,
        brush,
        eraser,
        smudge,
        shapes,
        gradient,
        bucket,
        select,
        clone,
        heal,
        debug,
        keepProportions,
        panelCollapsed,
        workflowSidePanelShare,
        aiRunPlace,
        aiToolRunChoices,
        maskTint,
      }),
      merge: mergePreferences,
      skipHydration: true,
    },
  ),
)
