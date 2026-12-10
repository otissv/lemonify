import { AiRunPlace } from '@/features/ai/ai-run-place'
import { DEFAULT_MASK_TINT } from '@/features/masks/mask-tint'
import { DEFAULT_SELECT_SETTINGS } from '@/features/painting/select-settings'
import {
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
} from '@/features/app/sidebar-width'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  CANVAS_SELECTION,
  NO_SELECTION,
  stepSelection,
} from '@/features/workflows/workflow-selection'
import { resetStores } from '@/store/reset-stores'
import {
  MAX_RECENT_UPSCALE_MODELS,
  PREFERENCES_STORAGE_KEY,
  SidebarTab,
  Tool,
  useUiStore,
  workflowSelectionOf,
} from '@/store/ui-store'

import { StepViewPart } from '@/features/overlay/step-view'
import { OverlayGuide } from '@/features/overlay/grid-guides'
import {
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_BUCKET_SETTINGS,
  DEFAULT_GRADIENT_SETTINGS,
  DEFAULT_ERASER_SETTINGS,
  DEFAULT_CLONE_SETTINGS,
  DEFAULT_HEAL_SETTINGS,
  DEFAULT_SMUDGE_SETTINGS,
  DEFAULT_SHAPE_SETTINGS,
  DEFAULT_SHAPE_TOOL_SETTINGS,
} from '@/features/painting/brush-settings'
import { chosenSource } from '@/features/painting/clone-source'
import { LibrarySort } from '@/features/library/library-view'
import {
  DEFAULT_WORKFLOW_SIDE_PANEL_SHARE,
  MAX_WORKFLOW_SIDE_PANEL_SHARE,
  MIN_WORKFLOW_SIDE_PANEL_SHARE,
} from '@/features/workflows/side-panel-share'

const StoredPreferencesSchema = z.object({
  state: z.record(z.string(), z.unknown()),
})

const FIRST = '6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b11'
const SECOND = '7a2d7d5f-1f54-4b9a-8b68-3e3a1a9a3c22'

describe('useUiStore', () => {
  beforeEach(() => {
    resetStores()
  })

  it('opens and closes the sidebar', () => {
    expect(useUiStore.getState().sidebarOpen).toBe(true)

    useUiStore.getState().setSidebarOpen(false)
    expect(useUiStore.getState().sidebarOpen).toBe(false)

    useUiStore.getState().setSidebarOpen(true)
    expect(useUiStore.getState().sidebarOpen).toBe(true)
  })

  it('starts with the panel at its default place on the Tools tab', () => {
    expect(useUiStore.getState().panelPosition).toBeNull()
    expect(useUiStore.getState().activeTool).toBe(Tool.Tools)
  })

  it('remembers where the panel was moved to', () => {
    useUiStore.getState().setPanelPosition({ x: 12, y: 34 })

    expect(useUiStore.getState().panelPosition).toEqual({ x: 12, y: 34 })
  })

  it('starts with the panel expanded and remembers when it is collapsed', () => {
    expect(useUiStore.getState().panelCollapsed).toBe(false)

    useUiStore.getState().setPanelCollapsed(true)

    expect(useUiStore.getState().panelCollapsed).toBe(true)
  })

  it('shows the original of a document only while asked to, and forgets it with the document', () => {
    const { setShowOriginal, forgetUi } = useUiStore.getState()
    expect(useUiStore.getState().showOriginal[FIRST]).toBeUndefined()

    setShowOriginal(FIRST, true)
    expect(useUiStore.getState().showOriginal[FIRST]).toBe(true)
    expect(useUiStore.getState().showOriginal[SECOND]).toBeUndefined()

    forgetUi(FIRST)
    expect(useUiStore.getState().showOriginal[FIRST]).toBeUndefined()
  })

  it('remembers the order documents and workflows were opened in, and forgets one that is closed or deleted', () => {
    const { visitItem, closeVisit, forgetUi } = useUiStore.getState()

    visitItem(FIRST)
    visitItem(SECOND)
    visitItem(FIRST)
    expect(useUiStore.getState().visitTrail).toEqual([SECOND, FIRST])

    closeVisit(FIRST)
    expect(useUiStore.getState().visitTrail).toEqual([SECOND])

    visitItem(FIRST)
    forgetUi(SECOND)
    expect(useUiStore.getState().visitTrail).toEqual([FIRST])
  })

  it('starts the sidebar on the Editor tab and switches tabs', () => {
    expect(useUiStore.getState().sidebarTab).toBe(SidebarTab.Editor)

    useUiStore.getState().setSidebarTab(SidebarTab.Workflow)

    expect(useUiStore.getState().sidebarTab).toBe(SidebarTab.Workflow)
  })

  describe('recent upscale models', () => {
    it('puts the latest model first without repeating models', () => {
      const { rememberUpscaleModel } = useUiStore.getState()

      rememberUpscaleModel('siax')
      rememberUpscaleModel('waifu')
      rememberUpscaleModel('siax')

      expect(useUiStore.getState().recentUpscaleModels).toEqual([
        'siax',
        'waifu',
      ])
    })

    it(`keeps the ${MAX_RECENT_UPSCALE_MODELS} most recent`, () => {
      const { rememberUpscaleModel } = useUiStore.getState()

      for (let index = 0; index < MAX_RECENT_UPSCALE_MODELS + 2; index += 1) {
        rememberUpscaleModel(`model-${index}`)
      }

      const recent = useUiStore.getState().recentUpscaleModels
      expect(recent).toHaveLength(MAX_RECENT_UPSCALE_MODELS)
      expect(recent.at(0)).toBe(`model-${MAX_RECENT_UPSCALE_MODELS + 1}`)
    })

    it('are kept in this browser with the guide and the sidebar width, and nothing else is', async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().rememberUpscaleModel('waifu')

      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toEqual({
        recentUpscaleModels: ['waifu'],
        overlayGuide: 'none',
        sidebarWidth: 256,
        brush: DEFAULT_BRUSH_SETTINGS,
        eraser: DEFAULT_ERASER_SETTINGS,
        smudge: DEFAULT_SMUDGE_SETTINGS,
        shapes: DEFAULT_SHAPE_TOOL_SETTINGS,
        gradient: DEFAULT_GRADIENT_SETTINGS,
        bucket: DEFAULT_BUCKET_SETTINGS,
        select: DEFAULT_SELECT_SETTINGS,
        maskTint: DEFAULT_MASK_TINT,
        clone: DEFAULT_CLONE_SETTINGS,
        heal: DEFAULT_HEAL_SETTINGS,
        debug: false,
        librarySort: LibrarySort.Newest,
        keepProportions: true,
        panelCollapsed: false,
        workflowSidePanelShare: DEFAULT_WORKFLOW_SIDE_PANEL_SHARE,
        aiRunPlace: AiRunPlace.Server,
        aiToolRunChoices: {},
      })
    })
  })

  describe('the screen preferences kept in this browser (UI persistence decisions 1, 5, 6 and 7)', () => {
    it('are kept when changed and read back on the next visit', async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().setLibrarySort(LibrarySort.Largest)
      useUiStore.getState().setKeepProportions(false)
      useUiStore.getState().setPanelCollapsed(true)
      useUiStore.getState().setWorkflowSidePanelShare(0.3)

      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({
        librarySort: LibrarySort.Largest,
        keepProportions: false,
        panelCollapsed: true,
        workflowSidePanelShare: 0.3,
      })

      const kept = localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? ''
      resetStores()
      localStorage.setItem(PREFERENCES_STORAGE_KEY, kept)
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState()).toMatchObject({
        librarySort: LibrarySort.Largest,
        keepProportions: false,
        panelCollapsed: true,
        workflowSidePanelShare: 0.3,
      })
    })

    it('read back a stored value that is not valid as its default, and a share out of range as the nearest it can be', async () => {
      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({
          state: {
            librarySort: 'shuffled',
            keepProportions: 'yes',
            panelCollapsed: 1,
            workflowSidePanelShare: 5,
          },
          version: 0,
        }),
      )
      await useUiStore.persist.rehydrate()

      expect(useUiStore.getState()).toMatchObject({
        librarySort: LibrarySort.Newest,
        keepProportions: true,
        panelCollapsed: false,
        workflowSidePanelShare: MAX_WORKFLOW_SIDE_PANEL_SHARE,
      })

      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({
          state: { workflowSidePanelShare: 'wide' },
          version: 0,
        }),
      )
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().workflowSidePanelShare).toBe(
        DEFAULT_WORKFLOW_SIDE_PANEL_SHARE,
      )
    })

    it('keeps the side panel share within its range when it is set', () => {
      useUiStore.getState().setWorkflowSidePanelShare(0.01)
      expect(useUiStore.getState().workflowSidePanelShare).toBe(
        MIN_WORKFLOW_SIDE_PANEL_SHARE,
      )
      useUiStore.getState().setWorkflowSidePanelShare(Number.NaN)
      expect(useUiStore.getState().workflowSidePanelShare).toBe(
        DEFAULT_WORKFLOW_SIDE_PANEL_SHARE,
      )
    })
  })

  describe('the gradient and paint bucket settings (painting decisions 34 and 35)', () => {
    it('are changed only to valid settings and kept in this browser', async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().setGradient({ type: 'radial', opacity: 40 })
      useUiStore.getState().setBucket({ tolerance: 0, contiguous: false })

      expect(() =>
        useUiStore.getState().setBucket({ tolerance: 300 }),
      ).toThrow()
      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({
        gradient: { ...DEFAULT_GRADIENT_SETTINGS, type: 'radial', opacity: 40 },
        bucket: { ...DEFAULT_BUCKET_SETTINGS, tolerance: 0, contiguous: false },
      })
    })

    it('read back a stored setting that is not valid as its default', async () => {
      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({
          state: {
            gradient: { type: 'conic', opacity: 50 },
            bucket: { tolerance: -1, colour: '#00ff00' },
          },
          version: 0,
        }),
      )
      await useUiStore.persist.rehydrate()

      expect(useUiStore.getState().gradient).toEqual({
        ...DEFAULT_GRADIENT_SETTINGS,
        opacity: 50,
      })
      expect(useUiStore.getState().bucket).toEqual({
        ...DEFAULT_BUCKET_SETTINGS,
        colour: '#00ff00',
      })
    })
  })

  describe('the selection tools settings (painting decision 38)', () => {
    it('are changed only to valid settings, kept in this browser, and read back field by field', async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().setSelect({ mode: 'subtract', tolerance: 5 })

      expect(() =>
        useUiStore.getState().setSelect({ tolerance: 256 }),
      ).toThrow()
      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({
        select: { ...DEFAULT_SELECT_SETTINGS, mode: 'subtract', tolerance: 5 },
      })

      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({
          state: { select: { mode: 'xor', tolerance: 9 } },
          version: 0,
        }),
      )
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().select).toEqual({
        ...DEFAULT_SELECT_SETTINGS,
        tolerance: 9,
      })
    })
  })

  describe('debugging', () => {
    it('is off at first, and kept in this browser once turned on or off', async () => {
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().debug).toBe(false)

      useUiStore.getState().setDebug(true)
      expect(useUiStore.getState().debug).toBe(true)
      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({ debug: true })

      useUiStore.getState().setDebug(false)
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().debug).toBe(false)
    })

    it('is read back off when what is stored is not true or false', async () => {
      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({ state: { debug: 'yes' }, version: 0 }),
      )
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().debug).toBe(false)
    })
  })

  describe('the brush', () => {
    it('is kept in this browser as it is changed, and read back with any setting that is not valid put back to its default', async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().setBrush({ size: 42, colour: '#00ff00' })

      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({
        brush: { size: 42, colour: '#00ff00' },
      })

      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({ state: { brush: { size: 9, flow: -4 } }, version: 0 }),
      )
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().brush).toEqual({
        ...DEFAULT_BRUSH_SETTINGS,
        size: 9,
      })
    })

    it('refuses a setting that is not valid', () => {
      expect(() => useUiStore.getState().setBrush({ size: 0 })).toThrow()
      expect(useUiStore.getState().brush).toEqual(DEFAULT_BRUSH_SETTINGS)
    })
  })

  describe('the shape tools (agent painting decisions 8 and 9)', () => {
    it('each keep their own settings, kept in this browser', async () => {
      await useUiStore.persist.rehydrate()

      useUiStore.getState().setShape('rectangle', { fill: true })
      useUiStore.getState().setShape('ellipse', { colour: '#00ff00' })

      const { shapes } = useUiStore.getState()
      expect(shapes.rectangle).toEqual({
        ...DEFAULT_SHAPE_SETTINGS,
        fill: true,
      })
      expect(shapes.ellipse).toEqual({
        ...DEFAULT_SHAPE_SETTINGS,
        colour: '#00ff00',
      })
      expect(shapes.line).toEqual(DEFAULT_SHAPE_SETTINGS)
      const stored = JSON.parse(
        localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null',
      )
      expect(stored.state.shapes.rectangle.fill).toBe(true)
    })

    it('refuses settings that are not valid', () => {
      expect(() =>
        useUiStore.getState().setShape('line', { size: -1 }),
      ).toThrow()
      expect(useUiStore.getState().shapes.line).toEqual(DEFAULT_SHAPE_SETTINGS)
    })

    it('remembers the tool picked from a group, which is not saved', async () => {
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().toolGroupChoices).toEqual({})

      useUiStore.getState().chooseInToolGroup('shapes', 'ellipse')

      expect(useUiStore.getState().toolGroupChoices).toEqual({
        shapes: 'ellipse',
      })
      expect(localStorage.getItem(PREFERENCES_STORAGE_KEY)).not.toContain(
        'toolGroupChoices',
      )
    })

    it("opens one group's menu at a time, and closes it", () => {
      useUiStore.getState().setOpenToolGroup('shapes')
      expect(useUiStore.getState().openToolGroup).toBe('shapes')

      useUiStore.getState().setOpenToolGroup(undefined)
      expect(useUiStore.getState().openToolGroup).toBeUndefined()
    })
  })

  describe('the smudge', () => {
    it("has settings of its own, kept in this browser apart from the other tools'", async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().setSmudge({ strength: 85, size: 12 })

      expect(useUiStore.getState().brush).toEqual(DEFAULT_BRUSH_SETTINGS)
      expect(useUiStore.getState().eraser).toEqual(DEFAULT_ERASER_SETTINGS)
      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({
        smudge: { strength: 85, size: 12 },
      })

      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({
          state: { smudge: { strength: 500, spacing: 20 } },
          version: 0,
        }),
      )
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().smudge).toEqual({
        ...DEFAULT_SMUDGE_SETTINGS,
        spacing: 20,
      })
    })

    it('refuses a setting that is not valid', () => {
      expect(() => useUiStore.getState().setSmudge({ strength: 0 })).toThrow()
      expect(useUiStore.getState().smudge).toEqual(DEFAULT_SMUDGE_SETTINGS)
    })
  })

  describe('the clone and the heal', () => {
    it("each have settings of their own, kept in this browser apart from the other tools' (decision 33)", async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().setClone({ aligned: false, size: 40 })
      useUiStore.getState().setHeal({ sampling: 'live' })

      expect(useUiStore.getState().clone).toEqual({
        ...DEFAULT_CLONE_SETTINGS,
        aligned: false,
        size: 40,
      })
      expect(useUiStore.getState().heal).toEqual({
        ...DEFAULT_HEAL_SETTINGS,
        sampling: 'live',
      })
      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({
        clone: { aligned: false, size: 40 },
        heal: { sampling: 'live' },
      })
      expect(() => useUiStore.getState().setHeal({ opacity: 0 })).toThrow()
    })

    it('each keep their own source, which is not saved, and set it once picked with "Set source"', async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().pickSourceFor('clone')
      expect(useUiStore.getState().pickingSource).toBe('clone')

      const source = chosenSource(FIRST, { x: 3, y: 4 })
      useUiStore.getState().setSource('clone', source)

      expect(useUiStore.getState().pickingSource).toBeUndefined()
      expect(useUiStore.getState().sources).toEqual({ clone: source })
      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).not.toHaveProperty('sources')
      expect(stored.state).not.toHaveProperty('pickingSource')
    })
  })

  describe('the eraser', () => {
    it("has settings of its own, kept in this browser apart from the brush's and read back with any that is not valid put back to its default", async () => {
      await useUiStore.persist.rehydrate()
      useUiStore.getState().setEraser({ size: 77, hardness: 10 })

      expect(useUiStore.getState().brush).toEqual(DEFAULT_BRUSH_SETTINGS)
      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({
        eraser: { size: 77, hardness: 10 },
        brush: DEFAULT_BRUSH_SETTINGS,
      })

      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({
          state: { eraser: { size: 5, spacing: 0, colour: '#ffffff' } },
          version: 0,
        }),
      )
      await useUiStore.persist.rehydrate()
      expect(useUiStore.getState().eraser).toEqual({
        ...DEFAULT_ERASER_SETTINGS,
        size: 5,
      })
    })

    it('refuses a setting that is not valid', () => {
      expect(() => useUiStore.getState().setEraser({ opacity: 0 })).toThrow()
      expect(useUiStore.getState().eraser).toEqual(DEFAULT_ERASER_SETTINGS)
    })
  })

  describe("the sidebar's width", () => {
    it('is kept in range, also when read back from this browser', async () => {
      useUiStore.getState().setSidebarWidth(9000)
      expect(useUiStore.getState().sidebarWidth).toBe(MAX_SIDEBAR_WIDTH)

      localStorage.setItem(
        PREFERENCES_STORAGE_KEY,
        JSON.stringify({ state: { sidebarWidth: 3 }, version: 0 }),
      )
      await useUiStore.persist.rehydrate()

      expect(useUiStore.getState().sidebarWidth).toBe(MIN_SIDEBAR_WIDTH)
    })
  })

  describe("the guide drawn in a tool's box", () => {
    it('is none until one is chosen, and kept in this browser', async () => {
      expect(useUiStore.getState().overlayGuide).toBe(OverlayGuide.None)
      await useUiStore.persist.rehydrate()

      useUiStore.getState().setOverlayGuide(OverlayGuide.GoldenSpiral)

      const stored = StoredPreferencesSchema.parse(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? 'null'),
      )
      expect(stored.state).toMatchObject({ overlayGuide: 'golden-spiral' })
    })
  })

  describe('the picture of a step that is shown', () => {
    it('is its edit picture until the result is chosen, and goes back when another step is selected', () => {
      const store = useUiStore.getState()
      store.selectStep(FIRST, 'a')
      expect(useUiStore.getState().stepViews[FIRST]).toBeUndefined()

      store.setStepView(FIRST, StepViewPart.Output)
      store.selectStep(FIRST, 'a')
      expect(useUiStore.getState().stepViews[FIRST]).toBe(StepViewPart.Output)

      store.selectStep(FIRST, 'b')
      expect(useUiStore.getState().stepViews[FIRST]).toBeUndefined()
    })

    it('is kept apart for each document and dropped with it', () => {
      const store = useUiStore.getState()
      store.setStepView(FIRST, StepViewPart.Output)
      expect(useUiStore.getState().stepViews[SECOND]).toBeUndefined()

      store.forgetUi(FIRST)
      expect(useUiStore.getState().stepViews[FIRST]).toBeUndefined()
    })
  })

  describe('sidebar steps', () => {
    it('expands and collapses a document or workflow', () => {
      useUiStore.getState().setItemExpanded(FIRST, true)
      expect(useUiStore.getState().expandedItems[FIRST]).toBe(true)

      useUiStore.getState().setItemExpanded(FIRST, false)
      expect(useUiStore.getState().expandedItems[FIRST]).toBe(false)
    })

    it('selects a step, and clears the selection', () => {
      useUiStore.getState().selectStep(FIRST, 'step-1')
      expect(useUiStore.getState().selectedSteps[FIRST]).toBe('step-1')

      useUiStore.getState().selectStep(FIRST, undefined)
      expect(useUiStore.getState().selectedSteps[FIRST]).toBeUndefined()
    })

    it('picks several steps together, starting over when one is selected', () => {
      const store = useUiStore.getState()
      store.selectStep(FIRST, 'a')
      expect(useUiStore.getState().markedSteps[FIRST]).toEqual(['a'])

      store.markSteps(FIRST, ['a', 'b'])
      expect(useUiStore.getState().markedSteps[FIRST]).toEqual(['a', 'b'])

      store.selectStep(FIRST, 'c')
      expect(useUiStore.getState().markedSteps[FIRST]).toEqual(['c'])
      store.selectStep(FIRST, undefined)
      expect(useUiStore.getState().markedSteps[FIRST]).toEqual([])
    })

    it('remembers which groups are folded, without keeping it between visits', () => {
      useUiStore.getState().setGroupCollapsed('group-1', true)
      expect(useUiStore.getState().collapsedGroups['group-1']).toBe(true)
      useUiStore.getState().setGroupCollapsed('group-1', false)
      expect(useUiStore.getState().collapsedGroups['group-1']).toBe(false)
      expect(
        JSON.stringify(
          useUiStore.persist.getOptions().partialize?.(useUiStore.getState()),
        ),
      ).not.toContain('group-1')
    })
  })

  describe('what a workflow’s options show', () => {
    it('is nothing until something is chosen', () => {
      expect(workflowSelectionOf(useUiStore.getState(), FIRST)).toEqual(
        NO_SELECTION,
      )
    })

    it('is one thing at a time: a step, or the canvas, inputs or output', () => {
      const { selectInWorkflow } = useUiStore.getState()

      selectInWorkflow(FIRST, stepSelection('s1'))
      expect(workflowSelectionOf(useUiStore.getState(), FIRST)).toEqual(
        stepSelection('s1'),
      )
      expect(useUiStore.getState().markedSteps[FIRST]).toEqual(['s1'])

      selectInWorkflow(FIRST, CANVAS_SELECTION)
      expect(workflowSelectionOf(useUiStore.getState(), FIRST)).toEqual(
        CANVAS_SELECTION,
      )
      expect(useUiStore.getState().selectedSteps[FIRST]).toBeUndefined()
      expect(useUiStore.getState().markedSteps[FIRST]).toEqual([])

      selectInWorkflow(FIRST, NO_SELECTION)
      expect(workflowSelectionOf(useUiStore.getState(), FIRST)).toEqual(
        NO_SELECTION,
      )
    })

    it('gives way to a step selected another way, such as with the keyboard', () => {
      const { selectInWorkflow, selectStep } = useUiStore.getState()
      selectInWorkflow(FIRST, CANVAS_SELECTION)

      selectStep(FIRST, 's2')

      expect(workflowSelectionOf(useUiStore.getState(), FIRST)).toEqual(
        stepSelection('s2'),
      )
    })
  })

  describe('the input image a workflow shows', () => {
    it('is none until one is chosen, and kept apart for each workflow but not in this browser', () => {
      const store = useUiStore.getState()
      expect(store.chosenInputs[FIRST]).toBeUndefined()

      store.chooseInput(FIRST, 'a')
      store.chooseInput(SECOND, 'b')

      expect(useUiStore.getState().chosenInputs).toEqual({
        [FIRST]: 'a',
        [SECOND]: 'b',
      })
    })
  })

  it('forgets everything the screen holds for a deleted document or workflow', () => {
    const store = useUiStore.getState()
    store.chooseInput(FIRST, 'a')
    store.selectStep(FIRST, 'x')
    store.setItemExpanded(FIRST, true)
    store.selectInWorkflow(FIRST, CANVAS_SELECTION)
    store.selectStep(SECOND, 'y')

    store.forgetUi(FIRST)

    const state = useUiStore.getState()
    expect(state.selectedSteps[FIRST]).toBeUndefined()
    expect(state.markedSteps[FIRST]).toBeUndefined()
    expect(state.expandedItems[FIRST]).toBeUndefined()
    expect(state.workflowFocus[FIRST]).toBeUndefined()
    expect(state.chosenInputs[FIRST]).toBeUndefined()
    expect(state.selectedSteps[SECOND]).toBe('y')
  })
})

describe('clicking a mask in the sidebar (painting decision 26)', () => {
  it('selects its step and makes its mask what the layer tools work on, until the step itself is clicked', () => {
    useUiStore.getState().pickMask('doc', 'step-1')

    expect(useUiStore.getState().selectedSteps.doc).toBe('step-1')
    expect(useUiStore.getState().maskPicked.doc).toBe(true)
    useUiStore.getState().selectStep('doc', 'step-1')
    expect(useUiStore.getState().maskPicked.doc).toBe(false)
  })
})
