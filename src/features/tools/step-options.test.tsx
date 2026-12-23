import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { drawWithServerPreviews } from '@/test/server-previews'

import { StepViewPart } from '@/features/overlay/step-view'
import { catalogueFor } from '@/features/ai/ai-defaults'
import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'
import { defaultUpscaleSettings } from '@/features/upscale/upscale-settings'
import { PreviewStatus } from '@/features/documents/document-render'
import { changeDocument } from '@/features/documents/documents-client'
import { waitForJob } from '@/features/jobs/follow-job'
import {
  createAiStep,
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import { MaskAddWay } from '@/features/masks/mask-add-ways'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { addStepAfter } from '@/features/pipeline/pipeline-actions'
import { listSources } from '@/features/sources/source-functions'
import { INITIAL_LIBRARY_STATE, useLibraryStore } from '@/store/library-store'
import { requestAiStep } from '@/features/render/render-functions'
import { pendingAiStepTool } from '@/features/ai/browser-ai-step-functions'
import { StepOptions } from '@/features/tools/step-options'
import { JobState } from '@/server/jobs/job-types'
import {
  AI_CATALOGUES,
  DOCUMENT_ID,
  documentView,
  echoChanges,
  loadDocumentIntoEditor,
  baseLayer,
} from '@/test/document-fixtures'
import { useUiStore } from '@/store/ui-store'
import { currentPipeline, usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/documents/documents-client', () => ({
  getDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
  updateDocument: vi.fn(),
  deleteDocument: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))
vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
}))
vi.mock('@/features/jobs/jobs-client', () => ({ cancelJob: vi.fn() }))
vi.mock('@/features/ai/browser-ai-step-functions', () => ({
  pendingAiStepTool: vi.fn(),
}))

const SETTINGS = { model: 'siax', scale: 4, iterations: 1, tta: false }

function upscaleStep(): PipelineStep {
  return createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
}

function firstStep(): PipelineStep | undefined {
  return currentPipeline(usePipelineStore.getState(), DOCUMENT_ID)?.steps.at(1)
}

function showOptionsOf(step?: PipelineStep): void {
  const view = documentView()
  echoChanges(vi.mocked(changeDocument), view)
  loadDocumentIntoEditor(view)
  if (step) addStepAfter(DOCUMENT_ID, step)
  render(<StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />)
}

describe('StepOptions', () => {
  beforeEach(() => {
    drawWithServerPreviews()
    resetStores()
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  describe("a step's own mask", () => {
    beforeEach(() => {
      vi.mocked(listSources).mockResolvedValue([])
    })

    function showMasked(picked: boolean): PipelineStep {
      const step = { ...createSharpStep('blur'), mask: asStepMask(REVEAL_ALL) }
      showOptionsOf(step)
      const added = firstStep()
      if (added === undefined) throw new Error('The step was not added.')
      act(() => {
        if (picked) useUiStore.getState().pickMask(DOCUMENT_ID, added.id)
        else useUiStore.getState().selectStep(DOCUMENT_ID, added.id)
      })
      return added
    }

    it("leaves the mask's options out of the step's options", async () => {
      showMasked(false)

      expect(await screen.findByLabelText('Name')).toBeVisible()
      expect(screen.queryByRole('switch', { name: 'Mask on' })).toBeNull()
      expect(screen.queryByRole('button', { name: 'Delete mask' })).toBeNull()
    })

    it("shows only the mask's options while the mask is edited", async () => {
      showMasked(true)

      expect(
        await screen.findByRole('switch', { name: 'Mask on' }),
      ).toBeVisible()
      expect(
        screen.getByRole('heading', { name: 'Mask of Blur' }),
      ).toBeVisible()
      expect(screen.queryByLabelText('Name')).toBeNull()
    })

    it('shows only the way of adding picked in the sidebar, and every way in Add to mask (masks decision 20)', async () => {
      const user = userEvent.setup()
      const step = {
        ...createPixelLayerStep('src-photo'),
        mask: asStepMask(REVEAL_ALL),
      }
      showOptionsOf(step)
      const added = firstStep()
      if (added === undefined) throw new Error('The step was not added.')
      act(() => {
        useUiStore.getState().pickMask(DOCUMENT_ID, added.id)
        useUiStore
          .getState()
          .openMaskAdding(DOCUMENT_ID, MaskAddWay.ColourRange)
      })

      const form = await screen.findByRole('group', { name: 'Color Range' })
      expect(
        within(form).getByRole('button', { name: 'Add by colour' }),
      ).toBeVisible()
      expect(
        screen.queryByRole('button', { name: 'Remove background' }),
      ).toBeNull()
      expect(screen.queryByRole('button', { name: 'Refine edge' })).toBeNull()

      await user.click(screen.getByRole('button', { name: 'Add to mask' }))
      const names = screen
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
      expect(names).toEqual([
        'Remove background',
        'Depth map',
        'Sky selection',
        'Person selection',
        'Face selection',
        'Click to select',
        'Color Range',
        'Image',
        'Select and Mask',
      ])
      await user.click(
        screen.getByRole('menuitem', { name: 'Remove background' }),
      )
      expect(screen.queryByRole('group', { name: 'Color Range' })).toBeNull()
      expect(
        within(
          screen.getByRole('group', { name: 'Remove background' }),
        ).getByRole('button', { name: 'Remove background' }),
      ).toBeVisible()
    })

    it('puts Load as selection, Copy or move and Delete at the bottom as icons, with no Apply mask (masks decisions 22 and 23)', async () => {
      const step = {
        ...createPixelLayerStep('src-photo'),
        mask: asStepMask(REVEAL_ALL),
      }
      showOptionsOf(step)
      const added = firstStep()
      if (added === undefined) throw new Error('The step was not added.')
      act(() => {
        useUiStore.getState().pickMask(DOCUMENT_ID, added.id)
      })

      const bar = await screen.findByRole('toolbar', { name: 'Mask actions' })
      expect(
        within(bar).queryByRole('button', { name: 'Apply mask' }),
      ).toBeNull()
      for (const name of [
        'Load as selection',
        'Delete mask',
        'More mask actions',
      ])
        expect(within(bar).getByRole('button', { name })).toHaveTextContent('')
    })

    it('forgets the way of adding when another step is selected', () => {
      act(() => {
        useUiStore.getState().openMaskAdding(DOCUMENT_ID, MaskAddWay.Image)
        useUiStore.getState().selectStep(DOCUMENT_ID, 'other')
      })
      expect(useUiStore.getState().maskAdding[DOCUMENT_ID]).toBeUndefined()
    })

    it('offers no way of adding a mask, which the sidebar row does', async () => {
      showOptionsOf(createSharpStep('blur'))
      const added = firstStep()
      if (added === undefined) throw new Error('The step was not added.')
      act(() => {
        useUiStore.getState().selectStep(DOCUMENT_ID, added.id)
      })

      expect(await screen.findByLabelText('Name')).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Add mask' })).toBeNull()
      expect(
        screen.queryByRole('button', { name: 'Add hiding mask' }),
      ).toBeNull()
      expect(
        screen.queryByRole('button', { name: 'Remove background' }),
      ).toBeNull()
    })
  })

  it('asks for a step to be selected when none is', () => {
    showOptionsOf()

    expect(
      screen.getByText('Select a step in the sidebar, or add one from Tools.'),
    ).toBeVisible()
  })

  describe('the first layer', () => {
    function showOpenImage(extra: ReadonlyArray<PipelineStep> = []): void {
      const view = documentView(extra)
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      useUiStore
        .getState()
        .selectStep(DOCUMENT_ID, baseLayer(view.source.id).id)
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )
    }

    beforeEach(() => {
      useLibraryStore.setState(INITIAL_LIBRARY_STATE)
      vi.mocked(listSources).mockResolvedValue([])
    })

    it('shows its image under the heading Pixel layer', () => {
      showOpenImage()

      expect(screen.getByRole('heading', { name: 'Pixel layer' })).toBeVisible()
      expect(screen.getByText('one.png')).toBeVisible()
    })

    it('offers its settings, since it is placed on the canvas like any layer', () => {
      showOpenImage()

      expect(screen.getByRole('slider', { name: 'Opacity' })).toBeVisible()
    })

    it('lists the image’s size, type and weight, and no explanation', () => {
      showOpenImage()

      expect(screen.getByText('10 × 10 px · PNG · 100 B')).toBeVisible()
      expect(
        screen.queryByText(/first Open image step/),
      ).not.toBeInTheDocument()
    })

    it('replaces the image with one from the menu, and does not add a step', async () => {
      const other = {
        ...documentView().source,
        id: 'src-other',
        fileName: 'other.png',
      }
      vi.mocked(listSources).mockResolvedValue([other])
      const user = userEvent.setup()
      showOpenImage()

      await user.click(
        await screen.findByRole('button', {
          name: 'Choose an image for image',
        }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'other.png' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: {
              type: 'set-image',
              stepId: baseLayer(documentView().source.id).id,
              sourceId: 'src-other',
            },
          }),
        )
      })
    })

    it('puts the list of your images on the side of the upload button, in one group', async () => {
      vi.mocked(listSources).mockResolvedValue([documentView().source])
      showOpenImage()

      const group = screen.getByRole('group', { name: 'image' })
      expect(
        within(group).getByRole('button', { name: 'Replace image…' }),
      ).toBeInTheDocument()
      expect(
        await within(group).findByRole('button', {
          name: 'Choose an image for image',
        }),
      ).toHaveAttribute('data-variant', 'secondary')
    })
  })

  describe('a step that uses a second image', () => {
    beforeEach(() => {
      useLibraryStore.setState(INITIAL_LIBRARY_STATE)
    })

    it('offers every image in the library, not only those the document uses', async () => {
      const mask = {
        ...documentView().source,
        id: 'src-mask',
        fileName: 'mask.png',
      }
      vi.mocked(listSources).mockResolvedValue([mask])
      const view = documentView()
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      const user = userEvent.setup()
      addStepAfter(DOCUMENT_ID, createSharpStep('boolean'))
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )

      await user.click(
        await screen.findByRole('button', {
          name: 'Choose an image for operand',
        }),
      )

      expect(
        await screen.findByRole('menuitem', { name: 'mask.png' }),
      ).toBeVisible()
      expect(
        screen.getByRole('menuitem', { name: 'Choose from library…' }),
      ).toBeVisible()
    })
  })

  describe('while an AI step runs (decision 6 of the browser preview to-do)', () => {
    it('lets a step above it be changed', async () => {
      const ai = upscaleStep()
      const blur = createSharpStep('blur')
      const view = documentView([ai, blur])
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      usePipelineStore.getState().setAiRun(DOCUMENT_ID, {
        jobId: 'job-1',
        stepId: ai.id,
        state: JobState.Running,
        progress: 0.4,
      })
      useUiStore.getState().selectStep(DOCUMENT_ID, blur.id)
      const user = userEvent.setup()
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )

      const name = screen.getByRole('textbox', { name: 'Name' })
      expect(name).toBeEnabled()
      await user.type(name, 'Soften{Enter}')

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: { type: 'rename-step', stepId: blur.id, name: 'Soften' },
          }),
        )
      })
    })
  })

  describe('naming a step', () => {
    it('says what kind of step it is and lets it be renamed, as one change', async () => {
      const blur = createSharpStep('blur')
      const view = documentView([blur])
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      useUiStore.getState().selectStep(DOCUMENT_ID, blur.id)
      const user = userEvent.setup()
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )

      expect(screen.getByRole('heading', { name: 'Blur' })).toBeVisible()
      await user.type(
        screen.getByRole('textbox', { name: 'Name' }),
        'Soften{Enter}',
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: { type: 'rename-step', stepId: blur.id, name: 'Soften' },
          }),
        )
      })
      expect(screen.getByRole('heading', { name: 'Blur' })).toBeVisible()
    })
  })

  describe('a filter or colour step’s blend', () => {
    function showBlur(): { id: string } {
      const blur = createSharpStep('blur', { sigma: 2 })
      const view = documentView([blur])
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      useUiStore.getState().selectStep(DOCUMENT_ID, blur.id)
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )
      return blur
    }

    it('is offered under the step’s own options, and saved as one change', async () => {
      const user = userEvent.setup()
      const blur = showBlur()

      expect(screen.getByRole('heading', { name: 'Blend' })).toBeVisible()
      await user.click(screen.getByRole('combobox', { name: 'Blend mode' }))
      await user.click(screen.getByRole('option', { name: 'Multiply' }))

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: {
              type: 'set-blend',
              stepId: blur.id,
              blend: { mode: 'multiply', opacity: 100 },
            },
          }),
        )
      })
    })

    it('is reset with the options by the one button below it, as one change', async () => {
      const user = userEvent.setup()
      const tint = {
        ...createSharpStep('tint', { colour: '#00ff00' }),
        blend: { mode: 'multiply' as const, opacity: 40 },
      }
      showOptionsOf(tint)
      const reset = screen.getByRole('button', { name: 'Reset to defaults' })
      const mode = screen.getByRole('combobox', { name: 'Blend mode' })

      expect(
        mode.compareDocumentPosition(reset) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      await user.click(reset)

      expect(changeDocument).toHaveBeenCalledTimes(2)
      expect(changeDocument).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({
          change: { type: 'reset-step', stepId: tint.id },
        }),
      )
      expect(firstStep()).toMatchObject({ options: { colour: '#ff0000' } })
      expect(firstStep()).not.toHaveProperty('blend')
    })

    it('is not offered for a geometry step, which changes the size of the picture', () => {
      const flip = createSharpStep('flip')
      loadDocumentIntoEditor(documentView([flip]))
      useUiStore.getState().selectStep(DOCUMENT_ID, flip.id)
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )

      expect(
        screen.queryByRole('heading', { name: 'Blend' }),
      ).not.toBeInTheDocument()
    })
  })

  describe('a layer', () => {
    beforeEach(() => {
      useLibraryStore.setState(INITIAL_LIBRARY_STATE)
      vi.mocked(listSources).mockResolvedValue([])
    })

    it('resets its placement and keeps its image', async () => {
      const user = userEvent.setup()
      showOptionsOf({
        ...createPixelLayerStep('src-one'),
        opacity: 30,
        anchor: 'southeast',
      })

      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )

      expect(firstStep()).toMatchObject({
        sourceId: 'src-one',
        opacity: 100,
        anchor: 'centre',
      })
    })

    it('shows its image and its settings under its name', () => {
      const layer = createPixelLayerStep('src-mask')
      const view = documentView([layer])
      loadDocumentIntoEditor({
        ...view,
        sources: [
          view.source,
          { ...view.source, id: 'src-mask', fileName: 'mask.png' },
        ],
      })
      useUiStore.getState().selectStep(DOCUMENT_ID, layer.id)
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )

      expect(screen.getByRole('heading', { name: 'Pixel layer' })).toBeVisible()
      expect(screen.getByText('mask.png')).toBeVisible()
      expect(screen.getByRole('slider', { name: 'Opacity' })).toBeVisible()
      expect(screen.getByRole('combobox', { name: 'Blend mode' })).toBeVisible()
    })

    it('says an empty layer has no image, and fills it from the menu without removing anything', async () => {
      const empty = createPixelLayerStep()
      const other = {
        ...documentView().source,
        id: 'src-other',
        fileName: 'other.png',
      }
      vi.mocked(listSources).mockResolvedValue([other])
      const view = documentView([empty])
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      useUiStore.getState().selectStep(DOCUMENT_ID, empty.id)
      const user = userEvent.setup()
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )

      expect(screen.getByText(/has no image yet/)).toBeVisible()
      expect(
        screen.queryByRole('button', { name: 'Remove image' }),
      ).not.toBeInTheDocument()
      expect(screen.getByRole('slider', { name: 'Opacity' })).toBeVisible()
      expect(
        screen.getByRole('button', { name: 'Choose image…' }),
      ).toBeVisible()

      await user.click(
        await screen.findByRole('button', {
          name: 'Choose an image for image',
        }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'other.png' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: {
              type: 'set-image',
              stepId: empty.id,
              sourceId: 'src-other',
            },
          }),
        )
      })
    })

    it('takes the image away from a layer and keeps its settings', async () => {
      const layer = { ...createPixelLayerStep('src-mask'), opacity: 40 }
      const view = documentView([layer])
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      useUiStore.getState().selectStep(DOCUMENT_ID, layer.id)
      const user = userEvent.setup()
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )

      await user.click(screen.getByRole('button', { name: 'Remove image' }))

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: { type: 'set-image', stepId: layer.id, sourceId: null },
          }),
        )
      })
    })

    it('saves a changed setting on the layer as one change', async () => {
      const layer = createPixelLayerStep('src-mask')
      const view = documentView([layer])
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      useUiStore.getState().selectStep(DOCUMENT_ID, layer.id)
      const user = userEvent.setup()
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )

      await user.click(screen.getByRole('combobox', { name: 'Blend mode' }))
      await user.click(screen.getByRole('option', { name: 'Multiply' }))

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: {
              type: 'set-layer',
              stepId: layer.id,
              settings: expect.objectContaining({ blend: 'multiply' }),
            },
          }),
        )
      })
    })
  })

  describe('a Sharp step', () => {
    it('shows the options of its tool under its name', () => {
      showOptionsOf(createSharpStep('blur'))

      expect(screen.getByRole('heading', { name: 'Blur' })).toBeVisible()
      expect(screen.getByLabelText('Sigma')).toBeVisible()
    })

    it('commits a change as one change after it settles', async () => {
      const user = userEvent.setup()
      showOptionsOf(createSharpStep('blur'))

      screen.getByRole('slider', { name: 'Sigma' }).focus()
      await user.keyboard('{ArrowRight}{ArrowRight}')

      expect(firstStep()).toMatchObject({ options: {} })
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          options: { sigma: expect.any(Number) },
        })
      })
    })

    it('commits when a field loses focus, without waiting', async () => {
      const user = userEvent.setup()
      showOptionsOf(createSharpStep('blur'))

      screen.getByRole('slider', { name: 'Sigma' }).focus()
      await user.keyboard('{ArrowRight}')
      await user.tab()

      expect(firstStep()).toMatchObject({
        options: { sigma: expect.any(Number) },
      })
    })

    it('shows what undo restores', async () => {
      const user = userEvent.setup()
      const blur = createSharpStep('blur', { sigma: 2 })
      showOptionsOf(blur)
      const slider = screen.getByRole('slider', { name: 'Sigma' })
      slider.focus()
      await user.keyboard('{ArrowRight}')
      await user.tab()
      await waitFor(() => {
        expect(firstStep()).not.toMatchObject({ options: { sigma: 2 } })
      })

      const restored = documentView([blur])
      usePipelineStore.getState().confirmDocument(restored, true)

      await waitFor(() => {
        expect(screen.getByRole('slider', { name: 'Sigma' })).toHaveAttribute(
          'aria-valuenow',
          '2',
        )
      })
    })

    it('resets its options to what a new step starts with, as one change', async () => {
      const user = userEvent.setup()
      showOptionsOf(createSharpStep('scale', { percent: 250 }))

      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )

      expect(firstStep()).toMatchObject({ options: { percent: 100 } })
      expect(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      ).toBeDisabled()
    })

    it('resets a resize to the size of the picture it acts on', async () => {
      const user = userEvent.setup()
      const resize = createSharpStep('resize', { width: 10, height: 10 })
      showOptionsOf(resize)
      act(() => {
        usePipelineStore.getState().setThumbnails(DOCUMENT_ID, [
          {
            stepId: resize.id,
            key: 'before',
            before: true,
            size: { width: 800, height: 600 },
          },
        ])
      })

      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )

      expect(firstStep()).toMatchObject({
        options: { width: 800, height: 600 },
      })
    })

    it('offers no reset while the options are already the ones it starts with', () => {
      showOptionsOf(createSharpStep('blur'))

      expect(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      ).toBeDisabled()
    })

    it('says when the step is switched off', () => {
      showOptionsOf({ ...createSharpStep('blur'), enabled: false })

      expect(screen.getByText('This step is off.')).toBeVisible()
    })
  })

  describe('a group', () => {
    it('resets the placement of an embedded document layer', async () => {
      const user = userEvent.setup()
      showOptionsOf({
        ...createEmbeddedDocumentStep([createSharpStep('blur')]),
        rotation: 45,
      })

      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )

      expect(firstStep()).toMatchObject({
        kind: 'embedded-document',
        rotation: 0,
      })
    })

    it('offers no reset for a plain group, which has nothing to reset', () => {
      showOptionsOf(createGroupStep([createSharpStep('blur')]))

      expect(
        screen.queryByRole('button', { name: 'Reset to defaults' }),
      ).not.toBeInTheDocument()
    })
  })

  describe('a step a tool draws on the picture for', () => {
    function showStep(
      steps: ReadonlyArray<PipelineStep>,
      selected: PipelineStep,
    ) {
      const view = documentView(steps)
      echoChanges(vi.mocked(changeDocument), view)
      loadDocumentIntoEditor(view)
      useUiStore.getState().selectStep(DOCUMENT_ID, selected.id)
      render(
        <StepOptions documentId={DOCUMENT_ID} catalogues={AI_CATALOGUES} />,
      )
    }

    it('says how to drag the box, beside the numbers', () => {
      const extract = createSharpStep('extract')
      showStep([extract], extract)

      expect(screen.getByText(/drag the box on the picture/i)).toBeVisible()
      expect(screen.getByLabelText(/^left/i)).toBeVisible()
    })

    it('offers the guides to draw in the box, and keeps the one chosen', async () => {
      const user = userEvent.setup()
      const extract = createSharpStep('extract')
      showStep([extract], extract)

      await user.click(screen.getByRole('combobox', { name: 'Guide' }))
      await user.click(screen.getByRole('option', { name: 'Golden spiral' }))

      expect(useUiStore.getState().overlayGuide).toBe('golden-spiral')
    })

    it('says it is showing the output, and offers no guide, while the output is chosen', () => {
      const extract = createSharpStep('extract')
      showStep([extract], extract)
      act(() => {
        useUiStore.getState().setStepView(DOCUMENT_ID, StepViewPart.Output)
      })

      expect(screen.getByText(/picture the step leaves/i)).toBeVisible()
      expect(
        screen.queryByRole('combobox', { name: 'Guide' }),
      ).not.toBeInTheDocument()
    })

    it('says to run the AI steps first while one ahead of it has not run', () => {
      const extract = createSharpStep('extract')
      const ai = upscaleStep()
      usePipelineStore.getState().setPreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        key: 'k',
        pendingStepIds: [ai.id],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [],
      })
      showStep([ai, extract], extract)

      expect(
        screen.getByText(/run the ai steps before this one/i),
      ).toBeVisible()
    })

    it('says nothing for a step no tool draws on', () => {
      const blur = createSharpStep('blur')
      showStep([blur], blur)

      expect(screen.queryByText(/drag the box/i)).not.toBeInTheDocument()
    })
  })

  describe('a face restoration step (AI tools decisions 41 and 45)', () => {
    function faceStep(strength: number): PipelineStep {
      return createAiStep({
        tool: AiToolId.FaceRestore,
        settings: { model: 'restoreformer-pp', strength },
      })
    }

    it('shows its model and Strength', () => {
      showOptionsOf(faceStep(60))
      expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent(
        'RestoreFormer++',
      )
      expect(
        screen.getByRole('textbox', { name: 'Strength value' }),
      ).toHaveValue('60')
    })

    it('saves a typed Strength on the step', async () => {
      const user = userEvent.setup()
      showOptionsOf(faceStep(100))
      const strength = screen.getByRole('textbox', { name: 'Strength value' })
      await user.clear(strength)
      await user.type(strength, '40{Enter}')
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { model: 'restoreformer-pp', strength: 40 },
        })
      })
    })

    it('resets to full Strength, as a new step starts', async () => {
      const user = userEvent.setup()
      showOptionsOf(faceStep(30))
      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { model: 'restoreformer-pp', strength: 100 },
        })
      })
    })
  })

  describe('a Colourise step (AI tools decisions 60 and 64)', () => {
    function colouriseStep(strength: number): PipelineStep {
      return createAiStep({
        tool: AiToolId.Colourise,
        settings: { model: 'ddcolor-large', strength },
      })
    }

    it('shows its model, its Strength and how to run it', () => {
      showOptionsOf(colouriseStep(70))
      expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent(
        'DDColor large',
      )
      expect(
        screen.getByRole('textbox', { name: 'Strength value' }),
      ).toHaveValue('70')
    })

    it('saves a typed Strength on the step', async () => {
      const user = userEvent.setup()
      showOptionsOf(colouriseStep(100))
      const strength = screen.getByRole('textbox', { name: 'Strength value' })
      await user.clear(strength)
      await user.type(strength, '35{Enter}')
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { model: 'ddcolor-large', strength: 35 },
        })
      })
    })

    it('resets to full Strength, as a new step starts', async () => {
      const user = userEvent.setup()
      showOptionsOf(colouriseStep(20))
      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { model: 'ddcolor-large', strength: 100 },
        })
      })
    })
  })

  describe('a Deblur step (AI tools decisions 66 and 70)', () => {
    function deblurStep(strength: number): PipelineStep {
      return createAiStep({
        tool: AiToolId.Deblur,
        settings: { blur: DeblurBlur.Focus, strength },
      })
    }

    it('shows its blur, its Strength and how to run it', () => {
      showOptionsOf(deblurStep(70))
      expect(screen.getByRole('combobox', { name: 'Blur' })).toHaveTextContent(
        'Focus',
      )
      expect(
        screen.getByRole('textbox', { name: 'Strength value' }),
      ).toHaveValue('70')
    })

    it('saves a typed Strength on the step', async () => {
      const user = userEvent.setup()
      showOptionsOf(deblurStep(100))
      const strength = screen.getByRole('textbox', { name: 'Strength value' })
      await user.clear(strength)
      await user.type(strength, '35{Enter}')
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { blur: DeblurBlur.Focus, strength: 35 },
        })
      })
    })

    it('resets to motion blur at full Strength, as a new step starts', async () => {
      const user = userEvent.setup()
      showOptionsOf(deblurStep(20))
      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { blur: DeblurBlur.Motion, strength: 100 },
        })
      })
    })
  })

  describe('a Low-light enhance step (AI tools decisions 72, 75 and 76)', () => {
    function lowLightStep(strength: number): PipelineStep {
      return createAiStep({
        tool: AiToolId.LowLight,
        settings: { model: 'cidnet-generalization', strength },
      })
    }

    it('shows its model, its Strength and no Brightness', () => {
      showOptionsOf(lowLightStep(70))
      expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent(
        'HVI-CIDNet',
      )
      expect(
        screen.getByRole('textbox', { name: 'Strength value' }),
      ).toHaveValue('70')
      expect(screen.queryByRole('slider', { name: 'Brightness' })).toBeNull()
    })

    it('saves a typed Strength on the step', async () => {
      const user = userEvent.setup()
      showOptionsOf(lowLightStep(100))
      const strength = screen.getByRole('textbox', { name: 'Strength value' })
      await user.clear(strength)
      await user.type(strength, '35{Enter}')
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { model: 'cidnet-generalization', strength: 35 },
        })
      })
    })

    it('resets to its model at full Strength, as a new step starts', async () => {
      const user = userEvent.setup()
      showOptionsOf(lowLightStep(20))
      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { model: 'cidnet-generalization', strength: 100 },
        })
      })
    })
  })

  describe('an upscale step', () => {
    it('starts from the settings it was added with', () => {
      showOptionsOf(upscaleStep())

      expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent(
        'NMKD Siax',
      )
      expect(screen.getByRole('combobox', { name: 'Scale' })).toHaveTextContent(
        '4×',
      )
      expect(
        screen.queryByRole('combobox', { name: 'Noise reduction' }),
      ).not.toBeInTheDocument()
    })

    it('resets its settings to the ones its catalogue starts from', async () => {
      const user = userEvent.setup()
      const catalogue = catalogueFor(AI_CATALOGUES, AiToolId.Upscale)
      if (catalogue?.tool !== AiToolId.Upscale) throw new Error('no catalogue')
      showOptionsOf(
        createAiStep({
          tool: AiToolId.Upscale,
          settings: { ...SETTINGS, scale: 2, tta: true },
        }),
      )

      await user.click(
        screen.getByRole('button', { name: 'Reset to defaults' }),
      )

      expect(firstStep()).toMatchObject({
        settings: JSON.parse(JSON.stringify(defaultUpscaleSettings(catalogue))),
      })
    })

    it('saves a changed scale on the step', async () => {
      const user = userEvent.setup()
      showOptionsOf(upscaleStep())

      await user.click(screen.getByRole('combobox', { name: 'Scale' }))
      await user.click(screen.getByRole('option', { name: '2×' }))

      await waitFor(() => {
        expect(firstStep()).toMatchObject({ settings: { scale: 2 } })
      })
    })

    it('offers noise reduction for a model that has it', async () => {
      const user = userEvent.setup()
      showOptionsOf(upscaleStep())

      await user.click(screen.getByRole('combobox', { name: 'Model' }))
      await user.click(screen.getByRole('option', { name: 'Waifu2x CUnet' }))

      expect(
        screen.getByRole('combobox', { name: 'Noise reduction' }),
      ).toBeInTheDocument()
      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { model: 'waifu', scale: 4, noise: 0 },
        })
      })
    })

    it('lists recently chosen models first', async () => {
      const user = userEvent.setup()
      showOptionsOf(upscaleStep())

      await user.click(screen.getByRole('combobox', { name: 'Model' }))
      await user.click(screen.getByRole('option', { name: 'Waifu2x CUnet' }))
      await user.click(screen.getByRole('combobox', { name: 'Model' }))

      const first = screen.getAllByRole('group').at(0) ?? document.body
      expect(first).toHaveAccessibleName('Recent')
      expect(
        within(first)
          .getAllByRole('option')
          .map((option) => option.textContent),
      ).toEqual(['Waifu2x CUnet'])
    })

    it('sets the number of passes and test-time augmentation', async () => {
      const user = userEvent.setup()
      showOptionsOf(upscaleStep())

      screen.getByRole('slider', { name: 'Passes' }).focus()
      await user.keyboard('{ArrowRight}')
      await user.click(
        screen.getByRole('switch', { name: 'Test-time augmentation' }),
      )

      await waitFor(() => {
        expect(firstStep()).toMatchObject({
          settings: { iterations: 2, tta: true },
        })
      })
    })

    it('offers Run while the step has no result, and runs the pending steps', async () => {
      const step = upscaleStep()
      vi.mocked(pendingAiStepTool).mockResolvedValue({
        tool: AiToolId.Upscale,
        settings: { model: 'm', scale: 2, iterations: 1, tta: false },
      })
      vi.mocked(requestAiStep).mockResolvedValue({
        id: 'job-1',
        kind: 'ai-step',
      } as never)
      vi.mocked(waitForJob).mockResolvedValue(undefined)
      const user = userEvent.setup()
      showOptionsOf(step)
      usePipelineStore.getState().setPreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        key: 'k',
        pendingStepIds: [step.id],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [],
      })

      await user.click(await screen.findByRole('button', { name: 'Run' }))

      expect(requestAiStep).toHaveBeenCalledWith({
        data: { documentId: DOCUMENT_ID, stepId: step.id },
      })
    })

    it('says the step has run, with no Run, once it has a result', async () => {
      showOptionsOf(upscaleStep())
      usePipelineStore.getState().setPreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        key: 'k',
        pendingStepIds: [],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [],
      })

      expect(await screen.findByText('This step has run.')).toBeVisible()
      expect(
        screen.queryByRole('button', { name: 'Run' }),
      ).not.toBeInTheDocument()
    })
  })

  describe('a Subject (AI) resize (AI tools decisions 56 and 59)', () => {
    function subjectResize() {
      return createSharpStep('resize', {
        width: 100,
        height: 100,
        position: 'subject',
      })
    }

    it("offers Run while U²-Net's matte of the picture before it is not worked out, and runs it", async () => {
      const step = subjectResize()
      vi.mocked(pendingAiStepTool).mockResolvedValue({
        tool: AiToolId.Saliency,
        settings: { model: 'u2net' },
      })
      vi.mocked(requestAiStep).mockResolvedValue({
        id: 'job-1',
        kind: 'ai-step',
      } as never)
      vi.mocked(waitForJob).mockResolvedValue(undefined)
      const user = userEvent.setup()
      showOptionsOf(step)
      usePipelineStore.getState().setPreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        key: 'k',
        pendingStepIds: [step.id],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [],
      })

      await user.click(await screen.findByRole('button', { name: 'Run' }))

      expect(requestAiStep).toHaveBeenCalledWith({
        data: { documentId: DOCUMENT_ID, stepId: step.id },
      })
    })

    it('has no Run for a resize to a point or by Attention, which need no model', async () => {
      showOptionsOf(
        createSharpStep('resize', {
          width: 100,
          height: 100,
          position: 'attention',
        }),
      )
      usePipelineStore.getState().setPreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        key: 'k',
        pendingStepIds: [],
        waitingLayerIds: [],
        outOfDateDepthIds: [],
        problems: [],
      })

      expect(
        await screen.findByRole('combobox', { name: 'Smart crop' }),
      ).toBeVisible()
      expect(screen.queryByText('This step has run.')).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Run' }),
      ).not.toBeInTheDocument()
    })
  })
})
