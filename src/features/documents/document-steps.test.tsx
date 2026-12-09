import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import {
  PreviewStatus,
  ThumbnailFrom,
} from '@/features/documents/document-render'
import {
  changeDocument,
  getDocument,
  listDocuments,
} from '@/features/documents/document-functions'
import { waitForJob } from '@/features/jobs/follow-job'
import { cancelJob } from '@/features/jobs/job-functions'
import { HIDE_ALL, REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import { MaskAddWay } from '@/features/masks/mask-add-ways'
import {
  createAiStep,
  createEmbeddedDocumentStep,
  createGroupStep,
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import {
  createDocumentLayerStep,
  createPixelLayerStep,
} from '@/features/pipeline/layer-kinds'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import {
  requestPreview,
  requestThumbnails,
} from '@/features/render/render-functions'
import { layerAsEmbeddedFn } from '@/features/workflows/create-from-functions'
import { listWorkflows } from '@/features/workflows/workflow-functions'
import { JobState } from '@/server/jobs/job-types'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { useUiStore } from '@/store/ui-store'
import { currentPipeline, usePipelineStore } from '@/store/pipeline-store'
import {
  DOCUMENT_ID,
  documentView,
  echoChanges,
} from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { pipelineOf } from '@/test/pipelines'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/documents/document-functions', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
}))
vi.mock('@/features/workflows/workflow-functions', () => ({
  listWorkflows: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))
vi.mock('@/features/workflows/create-from-functions', async (original) => ({
  ...(await original<object>()),
  layerAsEmbeddedFn: vi.fn(),
}))
vi.mock('@/features/jobs/job-functions', () => ({ cancelJob: vi.fn() }))

const BLUR = createSharpStep('blur', { sigma: 2 })
const FLIP = createSharpStep('flip')
const UPSCALE = createAiStep({
  tool: AiToolId.Upscale,
  settings: { model: 'siax', scale: 4, iterations: 1, tta: false },
})

const SUMMARY = {
  id: DOCUMENT_ID,
  name: 'one.png',
  source: documentView().source,
  revision: 0,
  updatedAt: '2026-01-01T00:00:00.000Z',
}

async function showSteps(
  steps: ReadonlyArray<PipelineStep>,
  user: ReturnType<typeof userEvent.setup>,
): Promise<HTMLElement> {
  const view = documentView(steps)
  vi.mocked(getDocument).mockResolvedValue(view)
  echoChanges(vi.mocked(changeDocument), view)
  await renderApp(`/documents/${DOCUMENT_ID}`)
  await user.click(
    await screen.findByRole('button', { name: 'Show steps of one.png' }),
  )
  return screen.findByRole('list', { name: 'Steps of one.png' })
}

describe('DocumentSteps', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(listWorkflows).mockResolvedValue([])
    vi.mocked(listDocuments).mockResolvedValue([SUMMARY])
    vi.mocked(requestPreview).mockResolvedValue({ id: 'p' } as never)
    vi.mocked(requestThumbnails).mockResolvedValue({ id: 't' } as never)
    vi.mocked(waitForJob).mockReturnValue(new Promise(() => undefined))
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('says there are no edits for a document with no steps', async () => {
    const user = userEvent.setup()
    await renderApp(`/documents/${DOCUMENT_ID}`)
    vi.mocked(getDocument).mockResolvedValue({
      ...documentView(),
      pipeline: pipelineOf(),
    })
    await user.click(
      await screen.findByRole('button', { name: 'Show steps of one.png' }),
    )

    expect(await screen.findByText('No edits yet.')).toBeVisible()
  })

  it('lists a layer with the name of its file', async () => {
    const list = await showSteps([BLUR], userEvent.setup())

    const items = within(list).getAllByRole('listitem')
    const canvas = items.at(-1) as HTMLElement
    expect(within(canvas).getByText('Pixel layer')).toBeInTheDocument()
    expect(within(canvas).getByText('one.png')).toBeInTheDocument()
  })

  it('says an empty pixel layer has no image yet, and does not call that a problem', async () => {
    const list = await showSteps([createPixelLayerStep()], userEvent.setup())

    const top = within(list).getAllByRole('listitem').at(0) as HTMLElement
    expect(within(top).getByText('No image yet')).toBeInTheDocument()
    expect(within(top).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('lets the first layer be hidden, moved and deleted like any other', async () => {
    const list = await showSteps([BLUR], userEvent.setup())

    const canvas = within(list).getAllByRole('listitem').at(-1) as HTMLElement
    expect(
      within(canvas).getByRole('button', { name: 'Hide Pixel layer' }),
    ).toBeEnabled()
    expect(
      within(canvas).getByRole('button', { name: 'Move Pixel layer up' }),
    ).toBeEnabled()
    expect(
      within(canvas).getByRole('button', { name: 'Delete Pixel layer' }),
    ).toBeEnabled()
    expect(canvas).toHaveAttribute('draggable', 'true')
  })

  it('lists the steps with the last on top, with what is set on each', async () => {
    const list = await showSteps([BLUR, FLIP], userEvent.setup())

    const names = within(list)
      .getAllByRole('button', { pressed: undefined })
      .map((button) => button.getAttribute('aria-label'))
      .filter((name) => name === 'Blur' || name === 'Flip')
    expect(names).toEqual(['Flip', 'Blur'])
    expect(within(list).getByText('1 option set')).toBeVisible()
    expect(within(list).getByText('Default options')).toBeVisible()
  })

  it('titles a step by its name, and keeps the tool’s name for its options', async () => {
    const list = await showSteps(
      [{ ...BLUR, name: 'Soften' }],
      userEvent.setup(),
    )

    expect(within(list).getByRole('button', { name: 'Soften' })).toBeVisible()
    expect(
      within(list).queryByRole('button', { name: 'Blur' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide Soften' })).toBeVisible()
  })

  it('says how a step is blended, naming only what differs from the defaults', async () => {
    const blended = {
      ...createSharpStep('blur', { sigma: 2 }),
      blend: { mode: 'multiply' as const, opacity: 50 },
    }
    const list = await showSteps([blended], userEvent.setup())

    expect(within(list).getByText('1 option set · multiply 50%')).toBeVisible()
  })

  it('shows a layer with its image, opacity and blend', async () => {
    const layer = {
      ...createPixelLayerStep('second'),
      opacity: 50,
      blend: 'multiply' as const,
    }
    const user = userEvent.setup()
    const view = documentView([layer])
    const second = { ...view.source, id: 'second', fileName: 'logo.png' }
    vi.mocked(getDocument).mockResolvedValue({
      ...view,
      sources: [view.source, second],
    })
    await renderApp(`/documents/${DOCUMENT_ID}`)
    await user.click(
      await screen.findByRole('button', { name: 'Show steps of one.png' }),
    )

    const list = await screen.findByRole('list', { name: 'Steps of one.png' })

    expect(
      await within(list).findByText('logo.png · 50% · multiply'),
    ).toBeVisible()
  })

  it('switches a step off, sending one change to the server', async () => {
    const user = userEvent.setup()
    await showSteps([BLUR], user)

    await user.click(screen.getByRole('button', { name: 'Hide Blur' }))

    await waitFor(() => {
      expect(changeDocument).toHaveBeenCalledWith({
        data: {
          id: DOCUMENT_ID,
          revision: 0,
          change: { type: 'set-enabled', stepId: BLUR.id, enabled: false },
        },
      })
    })
    expect(
      await screen.findByRole('button', { name: 'Show Blur' }),
    ).toBeVisible()
  })

  it('deletes a step', async () => {
    const user = userEvent.setup()
    await showSteps([BLUR, FLIP], user)

    await user.click(screen.getByRole('button', { name: 'Delete Blur' }))

    expect(
      screen.queryByRole('button', { name: 'Blur' }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Flip' })).toBeVisible()
    await waitFor(() => {
      expect(changeDocument).toHaveBeenCalledWith({
        data: {
          id: DOCUMENT_ID,
          revision: 0,
          change: { type: 'remove-step', stepId: BLUR.id },
        },
      })
    })
  })

  it('moves a step up, which is later in the pipeline, with its button', async () => {
    const user = userEvent.setup()
    const list = await showSteps([BLUR, FLIP], user)

    await user.click(screen.getByRole('button', { name: 'Move Blur up' }))

    await waitFor(() => {
      expect(changeDocument).toHaveBeenCalledWith({
        data: {
          id: DOCUMENT_ID,
          revision: 0,
          change: { type: 'move-step', stepId: BLUR.id, to: 2 },
        },
      })
    })
    const order = within(list)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'))
      .filter((name) => name === 'Blur' || name === 'Flip')
    expect(order).toEqual(['Blur', 'Flip'])
  })

  it('offers no move that would leave the pipeline', async () => {
    const user = userEvent.setup()
    await showSteps([BLUR, FLIP], user)

    expect(screen.getByRole('button', { name: 'Move Flip up' })).toBeDisabled()
    expect(
      screen.getByRole('button', { name: 'Move Pixel layer down' }),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Blur down' })).toBeEnabled()
  })

  describe("a step's mask button", () => {
    function maskOfBlur(): unknown {
      const pipeline = currentPipeline(usePipelineStore.getState(), DOCUMENT_ID)
      return pipeline?.steps.find(({ id }) => id === BLUR.id)?.mask
    }

    it('adds a mask that shows everything and opens it for editing', async () => {
      const user = userEvent.setup()
      await showSteps([BLUR], user)

      await user.click(screen.getByRole('button', { name: 'Add mask to Blur' }))

      const edit = await screen.findByRole('button', {
        name: 'Edit the mask of Blur',
      })
      expect(maskOfBlur()).toEqual(asStepMask(REVEAL_ALL))
      expect(edit).toHaveAttribute('aria-pressed', 'true')
      expect(useUiStore.getState().selectedSteps[DOCUMENT_ID]).toBe(BLUR.id)
      expect(useUiStore.getState().maskPicked[DOCUMENT_ID]).toBe(true)
      expect(useUiStore.getState().activeTool).toBe('options')
    })

    it('adds the mask chosen from its menu, and shows that choice next time', async () => {
      const user = userEvent.setup()
      await showSteps([BLUR, FLIP], user)

      screen.getByRole('button', { name: 'Add mask to Flip' }).focus()
      await user.keyboard('{ArrowDown}')
      await user.click(
        await screen.findByRole('menuitemradio', { name: 'Add hiding mask' }),
      )

      await screen.findByRole('button', { name: 'Edit the mask of Flip' })
      expect(
        screen.getByRole('button', { name: 'Add hiding mask to Blur' }),
      ).toBeVisible()
      await user.click(
        screen.getByRole('button', { name: 'Add hiding mask to Blur' }),
      )
      await screen.findByRole('button', { name: 'Edit the mask of Blur' })
      expect(maskOfBlur()).toEqual(asStepMask(HIDE_ALL))
    })

    it('offers Color Range, Image and Select and Mask, each opening only its settings in the mask (masks decision 20)', async () => {
      const user = userEvent.setup()
      await showSteps([BLUR], user)

      screen.getByRole('button', { name: 'Add mask to Blur' }).focus()
      await user.keyboard('{ArrowDown}')
      for (const name of ['Color Range', 'Image', 'Select and Mask'])
        expect(await screen.findByRole('menuitemradio', { name })).toBeVisible()
      await user.click(screen.getByRole('menuitemradio', { name: 'Image' }))

      await screen.findByRole('button', { name: 'Edit the mask of Blur' })
      expect(maskOfBlur()).toEqual(asStepMask(HIDE_ALL))
      expect(useUiStore.getState().maskPicked[DOCUMENT_ID]).toBe(true)
      expect(useUiStore.getState().maskAdding[DOCUMENT_ID]).toBe(
        MaskAddWay.Image,
      )
    })

    it('opens the way picked on a step that has a mask, keeping the mask', async () => {
      const user = userEvent.setup()
      const masked = { ...BLUR, mask: asStepMask(REVEAL_ALL) }
      await showSteps([masked], user)

      screen.getByRole('button', { name: 'Edit the mask of Blur' }).focus()
      await user.keyboard('{ArrowDown}')
      await user.click(
        await screen.findByRole('menuitemradio', { name: 'Select and Mask' }),
      )

      expect(maskOfBlur()).toEqual(asStepMask(REVEAL_ALL))
      expect(useUiStore.getState().maskPicked[DOCUMENT_ID]).toBe(true)
      expect(useUiStore.getState().maskAdding[DOCUMENT_ID]).toBe(
        MaskAddWay.SelectAndMask,
      )
    })

    it('offers Remove background only on a pixel layer', async () => {
      const user = userEvent.setup()
      await showSteps([BLUR], user)

      screen.getByRole('button', { name: 'Add mask to Blur' }).focus()
      await user.keyboard('{ArrowDown}')
      expect(
        await screen.findByRole('menuitemradio', { name: 'Add mask' }),
      ).toBeVisible()
      expect(
        screen.queryByRole('menuitemradio', { name: 'Remove background' }),
      ).toBeNull()
      await user.keyboard('{Escape}')

      screen.getByRole('button', { name: 'Add mask to Pixel layer' }).focus()
      await user.keyboard('{ArrowDown}')
      expect(
        await screen.findByRole('menuitemradio', { name: 'Remove background' }),
      ).toBeVisible()
    })

    it("edits a step's mask and stops, from the same button (painting decision 26)", async () => {
      const user = userEvent.setup()
      const masked = { ...BLUR, mask: asStepMask(REVEAL_ALL) }
      await showSteps([masked, createMaskLayerStep(REVEAL_ALL)], user)

      const edit = screen.getByRole('button', { name: 'Edit the mask of Blur' })
      expect(edit).toHaveAttribute('aria-pressed', 'false')
      expect(
        screen.queryByRole('button', { name: /to Mask layer$|of Mask layer$/ }),
      ).toBeNull()
      await user.click(edit)
      expect(useUiStore.getState().selectedSteps[DOCUMENT_ID]).toBe(masked.id)
      expect(useUiStore.getState().maskPicked[DOCUMENT_ID]).toBe(true)
      expect(edit).toHaveAttribute('aria-pressed', 'true')

      await user.click(edit)
      expect(useUiStore.getState().selectedSteps[DOCUMENT_ID]).toBe(masked.id)
      expect(useUiStore.getState().maskPicked[DOCUMENT_ID]).toBe(false)
      expect(edit).toHaveAttribute('aria-pressed', 'false')
    })
  })

  it('selects a step and shows its options', async () => {
    const user = userEvent.setup()
    await showSteps([BLUR], user)

    await user.click(screen.getByRole('button', { name: 'Blur' }))

    expect(useUiStore.getState().selectedSteps[DOCUMENT_ID]).toBe(BLUR.id)
    expect(useUiStore.getState().activeTool).toBe('options')
  })

  it('shows the small picture the server made for a step', async () => {
    const user = userEvent.setup()
    const list = await showSteps([BLUR], user)

    usePipelineStore
      .getState()
      .setThumbnails(DOCUMENT_ID, [{ stepId: BLUR.id, key: 'abc' }])

    await waitFor(() => {
      expect(
        list.querySelector('[data-slot="step-thumbnail"]'),
      ).toHaveAttribute(
        'src',
        `/api/documents/${DOCUMENT_ID}/renders/thumbnail/abc`,
      )
    })
  })

  it('shows the small picture the engine drew while an engine draws the canvas, and the server’s for a step with no browser version (decisions 12 and 36)', async () => {
    vi.spyOn(renderEngine, 'status').mockReturnValue(EngineStatus.WebGpu)
    const median = createSharpStep('median', { size: 3 })
    const user = userEvent.setup()
    const list = await showSteps([BLUR, median], user)

    usePipelineStore.getState().setThumbnails(DOCUMENT_ID, [
      { stepId: BLUR.id, key: 'old-blur' },
      { stepId: median.id, key: 'median' },
    ])
    useBrowserPictureStore.getState().setEngineThumbnails(DOCUMENT_ID, {
      ask: { stepIds: [median.id], beforeStepIds: [], tileStepIds: [] },
      thumbnails: [
        {
          stepId: BLUR.id,
          from: ThumbnailFrom.Engine,
          picture: {
            key: 'k',
            url: 'blob:blur',
            size: { width: 10, height: 10 },
          },
        },
        { stepId: median.id, from: ThumbnailFrom.Server },
      ],
    })

    await waitFor(() => {
      const sources = [
        ...list.querySelectorAll('[data-slot="step-thumbnail"]'),
      ].map((image) => image.getAttribute('src'))
      expect(sources).toEqual([
        `/api/documents/${DOCUMENT_ID}/renders/thumbnail/median`,
        'blob:blur',
      ])
    })
    vi.mocked(renderEngine.status).mockRestore()
  })

  describe('a step a tool draws on the picture for', () => {
    const EXTRACT = createSharpStep('extract', {
      left: 0,
      top: 0,
      width: 4,
      height: 4,
    })

    it('shows the picture before and the picture after, and has no such pair for another step', async () => {
      const user = userEvent.setup()
      const list = await showSteps([BLUR, EXTRACT], user)
      usePipelineStore.getState().setThumbnails(DOCUMENT_ID, [
        { stepId: BLUR.id, key: 'blur' },
        { stepId: EXTRACT.id, key: 'after' },
        { stepId: EXTRACT.id, key: 'before', before: true },
      ])

      const pictures = within(list).getByRole('group', {
        name: 'Pictures of Extract',
      })
      await waitFor(() => {
        const sources = [...pictures.querySelectorAll('img')].map((image) =>
          image.getAttribute('src'),
        )
        expect(sources).toEqual([
          `/api/documents/${DOCUMENT_ID}/renders/thumbnail/after`,
          `/api/documents/${DOCUMENT_ID}/renders/thumbnail/before`,
        ])
      })
      expect(
        within(list).queryAllByRole('group', { name: /Pictures of/ }),
      ).toHaveLength(1)
    })

    it('lists the output above the step, as the steps are listed with the latest on top', async () => {
      const user = userEvent.setup()
      const list = await showSteps([EXTRACT], user)

      const pictures = within(list).getByRole('group', {
        name: 'Pictures of Extract',
      })
      const names = [
        ...pictures.querySelectorAll('[data-slot="step-name"]'),
      ].map((name) => name.textContent)
      expect(names).toEqual(['Output', 'Extract'])
    })

    it('selects the step and shows its result when the result is chosen, and its edit picture when that is', async () => {
      const user = userEvent.setup()
      const list = await showSteps([EXTRACT], user)

      await user.click(
        within(list).getByRole('button', { name: 'Output of Extract' }),
      )
      expect(useUiStore.getState().selectedSteps[DOCUMENT_ID]).toBe(EXTRACT.id)
      expect(useUiStore.getState().stepViews[DOCUMENT_ID]).toBe('output')
      expect(
        within(list).getByRole('button', { name: 'Output of Extract' }),
      ).toHaveAttribute('aria-pressed', 'true')
      expect(
        within(list).getByRole('button', { name: 'Extract picture' }),
      ).toHaveAttribute('aria-pressed', 'false')

      await user.click(
        within(list).getByRole('button', { name: 'Extract picture' }),
      )
      expect(useUiStore.getState().stepViews[DOCUMENT_ID]).not.toBe('output')
      expect(
        within(list).getByRole('button', { name: 'Extract picture' }),
      ).toHaveAttribute('aria-pressed', 'true')
    })

    it('keeps picking steps together with a held key from the edit picture, without choosing a picture', async () => {
      const user = userEvent.setup()
      const list = await showSteps([BLUR, EXTRACT], user)
      await user.click(within(list).getByRole('button', { name: 'Blur' }))

      await user.keyboard('{Control>}')
      await user.click(
        within(list).getByRole('button', { name: 'Extract picture' }),
      )
      await user.keyboard('{/Control}')

      expect(useUiStore.getState().markedSteps[DOCUMENT_ID]).toEqual(
        expect.arrayContaining([BLUR.id, EXTRACT.id]),
      )
      expect(useUiStore.getState().stepViews[DOCUMENT_ID]).toBeUndefined()
    })

    it('shows neither as chosen while another step is selected', async () => {
      const user = userEvent.setup()
      const list = await showSteps([BLUR, EXTRACT], user)
      await user.click(within(list).getByRole('button', { name: 'Blur' }))

      expect(
        within(list).getByRole('button', { name: 'Extract picture' }),
      ).toHaveAttribute('aria-pressed', 'false')
      expect(
        within(list).getByRole('button', { name: 'Output of Extract' }),
      ).toHaveAttribute('aria-pressed', 'false')
    })
  })

  describe('a group', () => {
    const MEMBER_ONE = createSharpStep('blur', { sigma: 3 })
    const MEMBER_TWO = createSharpStep('flop')
    const GROUP = createGroupStep([MEMBER_ONE, MEMBER_TWO], 'Look')

    function lastChange(): unknown {
      const call = vi.mocked(changeDocument).mock.calls.at(-1)
      return (call?.[0] as { data: { change: unknown } } | undefined)?.data
        .change
    }

    it('lists its steps under it, the last on top, and says how many it holds', async () => {
      const list = await showSteps([GROUP], userEvent.setup())

      const inner = within(list).getByRole('list', { name: 'Steps in Look' })
      const names = within(inner)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
        .filter((name) => name === 'Blur' || name === 'Flop')
      expect(names).toEqual(['Flop', 'Blur'])
      expect(within(list).getByText('2 steps')).toBeVisible()
    })

    it('folds away its steps and shows them again', async () => {
      const user = userEvent.setup()
      const list = await showSteps([GROUP], user)

      await user.click(
        within(list).getByRole('button', { name: 'Collapse Look' }),
      )
      expect(
        within(list).queryByRole('list', { name: 'Steps in Look' }),
      ).not.toBeInTheDocument()

      await user.click(
        within(list).getByRole('button', { name: 'Expand Look' }),
      )
      expect(
        within(list).getByRole('list', { name: 'Steps in Look' }),
      ).toBeVisible()
    })

    it('is switched off with one change to the group', async () => {
      const user = userEvent.setup()
      await showSteps([GROUP], user)

      await user.click(screen.getByRole('button', { name: 'Hide Look' }))

      await waitFor(() => {
        expect(lastChange()).toEqual({
          type: 'set-enabled',
          stepId: GROUP.id,
          enabled: false,
        })
      })
    })

    it('is deleted with the steps in it', async () => {
      const user = userEvent.setup()
      await showSteps([GROUP], user)

      await user.click(screen.getByRole('button', { name: 'Delete Look' }))

      await waitFor(() => {
        expect(lastChange()).toEqual({ type: 'remove-step', stepId: GROUP.id })
      })
    })

    it('is made from steps picked with ctrl, with the toolbar button', async () => {
      const user = userEvent.setup()
      await showSteps([BLUR, FLIP], user)
      const group = screen.getByRole('button', {
        name: 'Group selected steps',
      })
      expect(group).toBeDisabled()

      await user.click(screen.getByRole('button', { name: 'Blur' }))
      await user.keyboard('{Control>}')
      await user.click(screen.getByRole('button', { name: 'Flip' }))
      await user.keyboard('{/Control}')
      expect(group).toBeEnabled()
      await user.click(group)

      await waitFor(() => {
        expect(lastChange()).toMatchObject({
          type: 'group-steps',
          group: { kind: 'group', steps: [BLUR, FLIP] },
        })
      })
    })

    it('cannot be made from steps that are not next to each other', async () => {
      const user = userEvent.setup()
      await showSteps([BLUR, FLIP], user)

      await user.click(screen.getByRole('button', { name: 'Pixel layer' }))
      await user.keyboard('{Control>}')
      await user.click(screen.getByRole('button', { name: 'Flip' }))
      await user.keyboard('{/Control}')

      expect(
        screen.getByRole('button', { name: 'Group selected steps' }),
      ).toBeDisabled()
    })

    it('can be made an embedded document layer from its options, and says so', async () => {
      const user = userEvent.setup()
      await showSteps([GROUP], user)

      await user.click(screen.getByRole('button', { name: 'Group Look' }))
      await user.click(
        await screen.findByRole('switch', { name: 'Embedded document layer' }),
      )

      await waitFor(() => {
        expect(lastChange()).toEqual({
          type: 'set-embedded',
          stepId: GROUP.id,
          embedded: true,
        })
      })
      expect(
        await screen.findByText('Embedded document · 2 steps'),
      ).toBeVisible()
    })

    it('shows where it is placed only once it is an embedded document layer', async () => {
      const user = userEvent.setup()
      await showSteps(
        [{ ...createEmbeddedDocumentStep(GROUP.steps, 'Look'), id: GROUP.id }],
        user,
      )

      await user.click(
        screen.getByRole('button', { name: 'Embedded document layer Look' }),
      )

      expect(
        await screen.findByRole('slider', { name: 'Opacity' }),
      ).toBeVisible()
    })

    it('can be taken apart from its options', async () => {
      const user = userEvent.setup()
      await showSteps([GROUP], user)

      await user.click(screen.getByRole('button', { name: 'Group Look' }))
      await user.click(await screen.findByRole('button', { name: 'Ungroup' }))

      await waitFor(() => {
        expect(lastChange()).toEqual({ type: 'ungroup', stepId: GROUP.id })
      })
    })
  })

  describe('a document or workflow layer', () => {
    const USED = { ...SUMMARY, id: 'd2', name: 'Poster' }

    async function showLayer(
      user: ReturnType<typeof userEvent.setup>,
    ): Promise<{ router: Awaited<ReturnType<typeof renderApp>>['router'] }> {
      vi.mocked(listDocuments).mockResolvedValue([SUMMARY, USED])
      const view = documentView([LAYER])
      vi.mocked(getDocument).mockResolvedValue(view)
      echoChanges(vi.mocked(changeDocument), view)
      const rendered = await renderApp(`/documents/${DOCUMENT_ID}`)
      await user.click(
        await screen.findByRole('button', { name: 'Show steps of one.png' }),
      )
      await screen.findByRole('list', { name: 'Steps of one.png' })
      return rendered
    }

    const LAYER = createDocumentLayerStep('d2')

    function lastChange(): unknown {
      const call = vi.mocked(changeDocument).mock.calls.at(-1)
      return (call?.[0] as { data: { change: unknown } } | undefined)?.data
        .change
    }

    it('has a menu that opens what it uses', async () => {
      const user = userEvent.setup()
      const { router } = await showLayer(user)

      await user.click(
        await screen.findByRole('button', {
          name: 'More actions for Document layer',
        }),
      )
      await user.click(screen.getByRole('menuitem', { name: 'Open Poster' }))

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/documents/d2')
      })
    })

    it('converts to an embedded document layer from its menu', async () => {
      const embedded = {
        ...createEmbeddedDocumentStep([createSharpStep('flip')]),
        id: LAYER.id,
      }
      vi.mocked(layerAsEmbeddedFn).mockResolvedValue(embedded)
      const user = userEvent.setup()
      await showLayer(user)

      await user.click(
        await screen.findByRole('button', {
          name: 'More actions for Document layer',
        }),
      )
      await user.click(
        screen.getByRole('menuitem', {
          name: 'Convert to embedded document layer',
        }),
      )

      expect(layerAsEmbeddedFn).toHaveBeenCalledWith({
        data: {
          holder: { kind: 'document', id: DOCUMENT_ID },
          stepId: LAYER.id,
        },
      })
      await waitFor(() => {
        expect(lastChange()).toEqual({ type: 'convert-step', step: embedded })
      })
    })

    it('offers no Open for a document that is gone', async () => {
      const user = userEvent.setup()
      await showSteps([createDocumentLayerStep('gone')], user)

      await user.click(
        await screen.findByRole('button', {
          name: 'More actions for Document layer',
        }),
      )

      expect(
        screen.queryByRole('menuitem', { name: /^Open/ }),
      ).not.toBeInTheDocument()
      expect(
        screen.getByRole('menuitem', {
          name: 'Convert to embedded document layer',
        }),
      ).toBeVisible()
    })

    it('is the only kind of row with a menu', async () => {
      const user = userEvent.setup()
      const list = await showSteps([], user)

      expect(
        within(list).queryByRole('button', { name: /^More actions for/ }),
      ).not.toBeInTheDocument()
    })

    it('says it waits while an AI step in what it uses has not run', async () => {
      const user = userEvent.setup()
      const layer = createDocumentLayerStep('d2')
      const list = await showSteps([layer], user)

      usePipelineStore.getState().setPreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        key: 'k',
        pendingStepIds: ['inner-ai'],
        waitingLayerIds: [layer.id],
        problems: [],
      })

      expect(
        await within(list).findByText('Waiting for an AI step to run'),
      ).toBeVisible()
    })
  })

  describe('an AI step', () => {
    it('says it has not run while the server has no result for it', async () => {
      const user = userEvent.setup()
      const list = await showSteps([UPSCALE], user)

      usePipelineStore.getState().setPreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        key: 'k',
        pendingStepIds: [UPSCALE.id],
        waitingLayerIds: [],
        problems: [],
      })

      expect(await within(list).findByText('Not run yet')).toBeVisible()
    })

    it('shows how far it has run, and cancels it', async () => {
      vi.mocked(cancelJob).mockResolvedValue({} as never)
      const user = userEvent.setup()
      const list = await showSteps([UPSCALE], user)

      usePipelineStore.getState().setAiRun(DOCUMENT_ID, {
        jobId: 'job-1',
        stepId: UPSCALE.id,
        state: JobState.Running,
        progress: 0.4,
      })

      expect(await within(list).findByText('Running 40%')).toBeVisible()
      await user.click(screen.getByRole('button', { name: 'Cancel Upscale' }))
      expect(cancelJob).toHaveBeenCalledWith({ data: { id: 'job-1' } })
    })

    it('shows why a run failed', async () => {
      const user = userEvent.setup()
      const list = await showSteps([UPSCALE], user)

      usePipelineStore.getState().setAiRun(DOCUMENT_ID, {
        jobId: null,
        stepId: UPSCALE.id,
        state: JobState.Failed,
        progress: 0,
        error: 'No GPU was found.',
      })

      expect(await within(list).findByText('No GPU was found.')).toBeVisible()
    })
  })

  it('cuts a long step name short on its row, with the whole name on hover', async () => {
    const user = userEvent.setup()
    const name = 'Brand watermark, bottom right, forty percent opacity, final'
    await showSteps([{ ...BLUR, name }], user)

    const label = screen
      .getAllByText(name)
      .find((element) => element.getAttribute('data-slot') === 'step-name')
    expect(label).toHaveClass('truncate')
    expect(label).toHaveAttribute('title', name)
  })

  describe('clipping masks (masks decision 14)', () => {
    it('clips a step to the step below from its ⋯ menu, as one change', async () => {
      const user = userEvent.setup()
      await showSteps([createPixelLayerStep(), BLUR], user)

      await user.click(
        screen.getByRole('button', { name: 'More actions for Blur' }),
      )
      await user.click(
        screen.getByRole('menuitem', { name: 'Create Clipping Mask' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith({
          data: {
            id: DOCUMENT_ID,
            revision: 0,
            change: { type: 'set-clipped', stepId: BLUR.id, clipped: true },
          },
        })
      })
    })

    it('shows a clipped step indented over its base, and releases it', async () => {
      const user = userEvent.setup()
      const list = await showSteps(
        [createPixelLayerStep(), { ...BLUR, clipped: true }],
        user,
      )

      const marker = within(list).getByRole('img', {
        name: 'Blur is clipped to the step below',
      })
      expect(marker.closest('li')).toHaveClass('ml-4')
      await user.click(
        screen.getByRole('button', { name: 'More actions for Blur' }),
      )
      await user.click(
        screen.getByRole('menuitem', { name: 'Release Clipping Mask' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith({
          data: {
            id: DOCUMENT_ID,
            revision: 0,
            change: { type: 'set-clipped', stepId: BLUR.id, clipped: false },
          },
        })
      })
    })

    it('offers no clipping mask for the lowest step of a list', async () => {
      const user = userEvent.setup()
      const group = createGroupStep([FLIP, BLUR], 'Look')
      await showSteps([group], user)

      await user.click(
        screen.getByRole('button', { name: 'More actions for Flip' }),
      )

      expect(await screen.findByRole('menu')).toBeVisible()
      expect(
        screen.queryByRole('menuitem', { name: 'Create Clipping Mask' }),
      ).not.toBeInTheDocument()
    })

    it('clips a group to the step below it', async () => {
      const user = userEvent.setup()
      const group = createGroupStep([FLIP], 'Look')
      await showSteps([BLUR, group], user)

      await user.click(
        screen.getByRole('button', { name: 'More actions for Look' }),
      )
      await user.click(
        screen.getByRole('menuitem', { name: 'Create Clipping Mask' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith({
          data: {
            id: DOCUMENT_ID,
            revision: 0,
            change: { type: 'set-clipped', stepId: group.id, clipped: true },
          },
        })
      })
    })
  })

  describe('Move to…', () => {
    it('moves a step into a group from its ⋯ menu, as one change', async () => {
      const user = userEvent.setup()
      const group = createGroupStep([FLIP], 'Look')
      await showSteps([BLUR, group], user)

      await user.click(
        screen.getByRole('button', { name: 'More actions for Blur' }),
      )
      const menu = await screen.findByRole('menu')
      expect(
        within(menu).getByRole('group', { name: 'Move to' }),
      ).toBeInTheDocument()
      await user.click(within(menu).getByRole('menuitem', { name: 'Look' }))

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith({
          data: {
            id: DOCUMENT_ID,
            revision: 0,
            change: {
              type: 'move-step',
              stepId: BLUR.id,
              to: 1,
              parentId: group.id,
            },
          },
        })
      })
    })

    it('takes a step out of a group to just after it', async () => {
      const user = userEvent.setup()
      const group = createGroupStep([FLIP], 'Look')
      await showSteps([group, BLUR], user)

      await user.click(
        screen.getByRole('button', { name: 'More actions for Flip' }),
      )
      await user.click(
        screen.getByRole('menuitem', { name: 'Top of the pipeline' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith({
          data: {
            id: DOCUMENT_ID,
            revision: 0,
            change: { type: 'move-step', stepId: FLIP.id, to: 2 },
          },
        })
      })
    })

    it('moves a group, and shows where it cannot go with the reason', async () => {
      const user = userEvent.setup()
      const group = createGroupStep([FLIP], 'Look')
      const embedded = createEmbeddedDocumentStep([BLUR], 'Badge')
      await showSteps([group, embedded], user)

      await user.click(
        screen.getByRole('button', { name: 'More actions for Badge' }),
      )
      const refused = screen.getByRole('menuitem', { name: /Look/ })
      expect(refused).toHaveAttribute('aria-disabled', 'true')
      expect(refused).toHaveTextContent(
        'A group cannot hold an embedded document layer.',
      )
      await user.keyboard('{Escape}')

      await user.click(
        screen.getByRole('button', { name: 'More actions for Look' }),
      )
      await user.click(screen.getByRole('menuitem', { name: 'Badge' }))
      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith({
          data: {
            id: DOCUMENT_ID,
            revision: 0,
            change: {
              type: 'move-step',
              stepId: group.id,
              to: 1,
              parentId: embedded.id,
            },
          },
        })
      })
    })

    it('keeps the menu of a document layer, with Move to… beside opening and converting it', async () => {
      const user = userEvent.setup()
      const layer = createDocumentLayerStep('d2')
      const group = createGroupStep([FLIP], 'Look')
      await showSteps([layer, group], user)

      await user.click(
        screen.getByRole('button', { name: 'More actions for Document layer' }),
      )
      expect(screen.getByRole('menuitem', { name: 'Look' })).toBeInTheDocument()
      expect(
        screen.getByRole('menuitem', {
          name: 'Convert to embedded document layer',
        }),
      ).toBeInTheDocument()
    })
  })
})
