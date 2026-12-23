import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { signOut } from '@/features/auth/auth-client'
import {
  changeDocument,
  createDocument,
  deleteDocument,
  getDocument,
  importDocument,
  listDocuments,
  redoDocument,
  undoDocument,
} from '@/features/documents/documents-client'
import { downloadDocument } from '@/features/documents/download-document'
import { uploadSource } from '@/features/documents/upload-source'
import { waitForJob } from '@/features/jobs/follow-job'
import { createSharpStep } from '@/features/pipeline/pipeline'
import {
  requestPreview,
  requestThumbnails,
  requestWorkflowPreview,
  requestWorkflowThumbnails,
} from '@/features/render/render-functions'
import { listSources } from '@/features/sources/source-functions'
import { INITIAL_LIBRARY_STATE, useLibraryStore } from '@/store/library-store'
import {
  getWorkflow,
  changeWorkflow,
  listRuns,
  listWorkflows,
} from '@/features/workflows/workflows-client'
import { Tool, useUiStore } from '@/store/ui-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import {
  DOCUMENT_ID,
  documentView,
  echoChanges,
  baseLayer,
  previewJob,
  addedStepEntry,
  withHistory,
  documentPage,
} from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { pipelineOf } from '@/test/pipelines'
import { workflowView, workflowPage, runPage } from '@/test/workflow-fixtures'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/auth/auth-client', () => ({ signOut: vi.fn() }))
vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  importDocument: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
  updateDocument: vi.fn(),
}))
vi.mock('@/features/documents/download-document', () => ({
  downloadDocument: vi.fn(),
}))
vi.mock('@/features/documents/upload-source', () => ({
  uploadSource: vi.fn(),
}))
vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
  deleteSource: vi.fn(),
}))
vi.mock('@/features/workflows/workflows-client', () => ({
  listWorkflows: vi.fn(),
  getWorkflow: vi.fn(),
  listRuns: vi.fn(),
  changeWorkflow: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
  requestWorkflowThumbnails: vi.fn(),
  requestWorkflowPreview: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))
vi.mock('@/features/jobs/jobs-client', () => ({ cancelJob: vi.fn() }))

const BLUR = createSharpStep('blur')

/** What a menu item says, without the key shown beside it. */
function itemLabel(item: HTMLElement): string {
  const shortcut = item.querySelector('[data-slot="menubar-shortcut"]')
  const text = item.textContent ?? ''
  const keys = shortcut?.textContent ?? ''
  return keys !== '' && text.endsWith(keys) ? text.slice(0, -keys.length) : text
}

/** What each item of an open menu says, ticked items included. */
function itemLabels(menu: HTMLElement): string[] {
  return [
    ...menu.querySelectorAll<HTMLElement>(
      '[role="menuitem"], [role="menuitemcheckbox"]',
    ),
  ].map(itemLabel)
}

async function openMenu(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
): Promise<HTMLElement> {
  await user.click(await screen.findByRole('menuitem', { name }))
  return screen.findByRole('menu')
}

describe('AppMenuBar', () => {
  beforeEach(() => {
    resetStores()
    useLibraryStore.setState(INITIAL_LIBRARY_STATE)
    vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
    vi.mocked(listDocuments).mockResolvedValue(documentPage())
    vi.mocked(requestPreview).mockResolvedValue({ id: 'p' } as never)
    vi.mocked(requestThumbnails).mockResolvedValue({ id: 't' } as never)
    vi.mocked(waitForJob).mockReturnValue(new Promise(() => undefined))
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  describe('with no document open', () => {
    it('sits in the bar at the top of the page', async () => {
      await renderApp()

      const banner = await screen.findByRole('banner')
      expect(
        within(banner).getByRole('menubar', { name: 'Application' }),
      ).toBeVisible()
      expect(
        within(banner)
          .getAllByRole('menuitem')
          .map((item) => item.textContent),
      ).toEqual(['File', 'View', 'Help', 'Account'])
    })

    it('opens the New document dialog from File, with its key shown', async () => {
      const user = userEvent.setup()
      await renderApp()

      const file = await openMenu(user, 'File')
      const item = within(file).getByRole('menuitem', {
        name: /New document/,
      })
      expect(item).toHaveTextContent('Alt+N')
      await user.click(item)

      expect(useUiStore.getState().newDocumentOpen).toBe(true)
    })

    it('opens an image from this computer', async () => {
      const opened = documentView([], DOCUMENT_ID, 'one.png')
      vi.mocked(uploadSource).mockResolvedValue(opened.source)
      vi.mocked(createDocument).mockResolvedValue(opened)
      vi.mocked(getDocument).mockResolvedValue(opened)
      const user = userEvent.setup()
      const { router } = await renderApp()
      const input = await screen.findByLabelText('Choose an image')
      const click = vi.spyOn(input as HTMLInputElement, 'click')

      await openMenu(user, 'File')
      await user.click(screen.getByRole('menuitem', { name: 'Open image' }))
      expect(click).toHaveBeenCalledTimes(1)
      await user.upload(
        input,
        new File(['x'], 'one.png', { type: 'image/png' }),
      )

      expect(createDocument).toHaveBeenCalledWith({
        sourceId: opened.source.id,
      })
      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${DOCUMENT_ID}`)
      })
    })

    it('says why the server refused an image', async () => {
      vi.mocked(uploadSource).mockRejectedValue(
        new Error('Use one of: image/png.'),
      )
      const user = userEvent.setup({ applyAccept: false })
      await renderApp()

      await user.upload(
        await screen.findByLabelText('Choose an image'),
        new File(['x'], 'a.txt', { type: 'text/plain' }),
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Use one of: image/png.',
      )
      expect(createDocument).not.toHaveBeenCalled()
    })

    it('opens a document on an image from the library', async () => {
      const opened = documentView([], DOCUMENT_ID, 'one.png')
      vi.mocked(listSources).mockResolvedValue([opened.source])
      vi.mocked(createDocument).mockResolvedValue(opened)
      vi.mocked(getDocument).mockResolvedValue(opened)
      const user = userEvent.setup()
      const { router } = await renderApp()

      await openMenu(user, 'File')
      await user.click(
        screen.getByRole('menuitem', { name: 'Open library image' }),
      )
      await user.click(
        await screen.findByRole('button', { name: 'Choose one.png' }),
      )

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${DOCUMENT_ID}`)
      })
    })

    it('shows only what applies with nothing open: no Edit menu, nothing to export or close', async () => {
      const user = userEvent.setup()
      await renderApp()

      const file = await openMenu(user, 'File')
      expect(within(file).getAllByRole('menuitem').map(itemLabel)).toEqual([
        'New document…',
        'Open image',
        'Open library image',
        'Import document…',
      ])
      expect(
        within(file).queryAllByRole('separator', { hidden: true }),
      ).toHaveLength(0)
      expect(
        screen.queryByRole('menuitem', { name: 'Edit' }),
      ).not.toBeInTheDocument()
    })

    it('shows and hides the sidebar from the View menu', async () => {
      const user = userEvent.setup()
      await renderApp()

      let view = await openMenu(user, 'View')
      const toggle = within(view).getByRole('menuitemcheckbox', {
        name: 'Sidebar',
      })
      expect(toggle).toBeChecked()
      expect(
        within(view).queryByRole('menuitem', { name: 'Tools' }),
      ).not.toBeInTheDocument()
      await user.click(toggle)
      expect(useUiStore.getState().sidebarOpen).toBe(false)

      view = await openMenu(user, 'View')
      await user.click(
        within(view).getByRole('menuitemcheckbox', { name: 'Sidebar' }),
      )
      expect(useUiStore.getState().sidebarOpen).toBe(true)
    })

    it('opens the last document or workflow from Editor and Workflow in the View menu', async () => {
      vi.mocked(listSources).mockResolvedValue([])
      const user = userEvent.setup()
      const { router } = await renderApp('/luts')

      let view = await openMenu(user, 'View')
      await user.click(within(view).getByRole('menuitem', { name: 'Workflow' }))
      await waitFor(() =>
        expect(router.state.location.pathname).toMatch(/^\/(workflows\/.+)?$/),
      )

      view = await openMenu(user, 'View')
      await user.click(within(view).getByRole('menuitem', { name: 'Editor' }))
      await waitFor(() =>
        expect(router.state.location.pathname).toMatch(/^\/(documents\/.+)?$/),
      )
    })

    it('shows the LUTs page from the View menu', async () => {
      vi.mocked(listSources).mockResolvedValue([])
      const user = userEvent.setup()
      const { router } = await renderApp()

      const view = await openMenu(user, 'View')
      await user.click(within(view).getByRole('menuitem', { name: 'LUTs' }))

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/luts')
      })
      expect(
        await screen.findByRole('toolbar', { name: 'LUT actions' }),
      ).toBeVisible()
    })

    it('shows the library page from the View menu', async () => {
      vi.mocked(listSources).mockResolvedValue([])
      const user = userEvent.setup()
      const { router } = await renderApp()

      const view = await openMenu(user, 'View')
      await user.click(within(view).getByRole('menuitem', { name: 'Library' }))

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/library')
      })
      expect(
        await screen.findByRole('heading', { name: 'Library', level: 1 }),
      ).toBeVisible()
    })

    it('offers the step preview in the View menu only on a workflow’s page', async () => {
      const user = userEvent.setup()
      await renderApp()

      const view = await openMenu(user, 'View')
      expect(
        within(view).queryByRole('menuitemcheckbox', { name: 'Step preview' }),
      ).not.toBeInTheDocument()
    })

    it('names the signed-in user and signs out', async () => {
      vi.mocked(signOut).mockResolvedValue(undefined as never)
      const user = userEvent.setup()
      const { router } = await renderApp()
      const navigate = vi.spyOn(router, 'navigate')

      const account = await openMenu(user, 'Account')
      expect(within(account).getByText('Ann')).toBeVisible()
      await user.click(
        within(account).getByRole('menuitem', { name: 'Sign out' }),
      )

      expect(signOut).toHaveBeenCalledTimes(1)
      await waitFor(() => {
        expect(navigate).toHaveBeenCalledWith({ to: '/sign-in' })
      })
    })
  })

  describe('with a document open', () => {
    const OTHER = {
      ...documentView().source,
      id: 'src-other',
      fileName: 'other.png',
    }

    it('offers Insert image and Replace image only where a document is open', async () => {
      const user = userEvent.setup()
      await renderApp()

      expect(
        screen.queryByRole('menuitem', { name: 'Edit' }),
      ).not.toBeInTheDocument()
      const file = await openMenu(user, 'File')
      for (const name of ['Insert image', 'Replace image']) {
        expect(
          within(file).queryByRole('menuitem', { name }),
        ).not.toBeInTheDocument()
      }
    })

    it('offers Select and Mask, Color Range and Quick Mask in the Select menu', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const select = await openMenu(user, 'Select')

      expect(itemLabels(select)).toEqual(
        expect.arrayContaining([
          'Select and Mask…',
          'Color Range…',
          'Quick Mask',
        ]),
      )
    })

    it('greys out Replace image when the document has no layer', async () => {
      const view = { ...documentView(), pipeline: pipelineOf() }
      vi.mocked(getDocument).mockResolvedValue(view)
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const edit = await openMenu(user, 'Edit')

      expect(
        within(edit).getByRole('menuitem', { name: 'Replace image' }),
      ).toHaveAttribute('aria-disabled', 'true')
      expect(
        within(edit).getByRole('menuitem', { name: 'Insert image' }),
      ).not.toHaveAttribute('aria-disabled', 'true')
    })

    it('inserts an image from the library as a layer on top of the selected step', async () => {
      const view = documentView([BLUR])
      vi.mocked(getDocument).mockResolvedValue(view)
      echoChanges(vi.mocked(changeDocument), view)
      vi.mocked(listSources).mockResolvedValue([OTHER])
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })
      useUiStore.getState().selectStep(DOCUMENT_ID, BLUR.id)

      const edit = await openMenu(user, 'Edit')
      await user.click(
        within(edit).getByRole('menuitem', { name: 'Insert image' }),
      )
      const dialog = await screen.findByRole('dialog', { name: 'Insert image' })
      await user.click(
        await within(dialog).findByRole('button', { name: 'Choose other.png' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: {
              type: 'add-step',
              step: expect.objectContaining({
                kind: 'pixel-layer',
                sourceId: 'src-other',
              }),
              index: 2,
            },
          }),
        )
      })
      await waitFor(() => {
        expect(
          screen.queryByRole('dialog', { name: 'Insert image' }),
        ).not.toBeInTheDocument()
      })
    })

    it('adds an empty pixel layer from Edit, on top of the selected step, and selects it', async () => {
      const view = documentView([BLUR])
      vi.mocked(getDocument).mockResolvedValue(view)
      echoChanges(vi.mocked(changeDocument), view)
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })
      useUiStore.getState().selectStep(DOCUMENT_ID, BLUR.id)

      const edit = await openMenu(user, 'Edit')
      await user.click(
        within(edit).getByRole('menuitem', { name: 'Add pixel layer' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: {
              type: 'add-step',
              step: expect.objectContaining({ kind: 'pixel-layer' }),
              index: 2,
            },
          }),
        )
      })
      const added = vi.mocked(changeDocument).mock.calls[0]?.[1].change
      if (added?.type !== 'add-step') throw new Error('no step added')
      expect(added.step).not.toHaveProperty('sourceId')
      expect(useUiStore.getState().selectedSteps[DOCUMENT_ID]).toBe(
        added.step.id,
      )
    })

    it('adds a LUT step from Edit, after the selected step (LUT decision 5)', async () => {
      const view = documentView([BLUR])
      vi.mocked(getDocument).mockResolvedValue(view)
      echoChanges(vi.mocked(changeDocument), view)
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })
      useUiStore.getState().selectStep(DOCUMENT_ID, BLUR.id)

      const edit = await openMenu(user, 'Edit')
      await user.click(within(edit).getByRole('menuitem', { name: 'Add LUT' }))

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: expect.objectContaining({
              type: 'add-step',
              step: expect.objectContaining({ kind: 'lut', input: 'srgb' }),
            }),
          }),
        )
      })
    })

    it('replaces the document’s image with one from the library, adding no step', async () => {
      const view = documentView([BLUR])
      vi.mocked(getDocument).mockResolvedValue(view)
      echoChanges(vi.mocked(changeDocument), view)
      vi.mocked(listSources).mockResolvedValue([OTHER])
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const edit = await openMenu(user, 'Edit')
      await user.click(
        within(edit).getByRole('menuitem', { name: 'Replace image' }),
      )
      const dialog = await screen.findByRole('dialog', {
        name: 'Replace image',
      })
      await user.click(
        await within(dialog).findByRole('button', { name: 'Choose other.png' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: {
              type: 'set-image',
              stepId: baseLayer(view.source.id).id,
              sourceId: 'src-other',
            },
          }),
        )
      })
    })

    it('uploads an image from the Insert image dialog', async () => {
      const view = documentView()
      vi.mocked(getDocument).mockResolvedValue(view)
      echoChanges(vi.mocked(changeDocument), view)
      vi.mocked(listSources).mockResolvedValue([])
      useLibraryStore.setState({ upload: vi.fn().mockResolvedValue(OTHER) })
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const edit = await openMenu(user, 'Edit')
      await user.click(
        within(edit).getByRole('menuitem', { name: 'Insert image' }),
      )
      await user.upload(
        await screen.findByLabelText('Upload from computer… file'),
        new File(['x'], 'other.png', { type: 'image/png' }),
      )

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            change: expect.objectContaining({ type: 'add-step' }),
          }),
        )
      })
    })

    it('sits in the bar at the top of the page, not in the Tools panel', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      await renderApp(`/documents/${DOCUMENT_ID}`)

      const panel = await screen.findByRole('dialog', { name: 'Tools' })

      expect(within(panel).queryByRole('menubar')).toBeNull()
      expect(
        within(screen.getByRole('banner')).getByRole('menubar', {
          name: 'Application',
        }),
      ).toBeVisible()
      expect(
        screen.queryByRole('dialog', { name: 'Menu' }),
      ).not.toBeInTheDocument()
    })

    it('closes the document from File, going home and keeping it in Recent', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      vi.mocked(listDocuments).mockResolvedValue(
        documentPage({
          ...documentView(),
          updatedAt: '2026-01-01T00:00:00.000Z',
          revision: 0,
        }),
      )
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const file = await openMenu(user, 'File')
      const close = within(file).getByRole('menuitem', {
        name: 'Close document',
      })
      expect(close).not.toHaveAttribute('aria-disabled', 'true')
      await user.click(close)

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/')
      })
      expect(deleteDocument).not.toHaveBeenCalled()
      expect(
        await screen.findByRole('list', { name: 'Recent images' }),
      ).toBeVisible()
    })

    it('goes back to the document opened before, and home once none is left', async () => {
      const OTHER_ID = '9b3e8e6a-2a65-4cab-9c79-4f4b2b0b4d33'
      const first = documentView([], DOCUMENT_ID, 'one.png')
      const second = documentView([], OTHER_ID, 'two.png')
      vi.mocked(getDocument).mockImplementation((id) =>
        Promise.resolve(id === OTHER_ID ? second : first),
      )
      vi.mocked(listDocuments).mockResolvedValue(
        documentPage(
          { ...first, updatedAt: '2026-01-01T00:00:00.000Z', revision: 0 },
          { ...second, updatedAt: '2026-01-02T00:00:00.000Z', revision: 0 },
        ),
      )
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })
      await router.navigate({ to: '/documents/$id', params: { id: OTHER_ID } })
      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${OTHER_ID}`)
      })

      let file = await openMenu(user, 'File')
      await user.click(
        within(file).getByRole('menuitem', { name: 'Close document' }),
      )
      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${DOCUMENT_ID}`)
      })

      await screen.findByRole('dialog', { name: 'Tools' })
      file = await openMenu(user, 'File')
      await user.click(
        within(file).getByRole('menuitem', { name: 'Close document' }),
      )
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/')
      })
    })

    it('puts Close document after Export, with a separator before it', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const file = await openMenu(user, 'File')
      const children = [...file.children]
      const exportIndex = children.findIndex(
        (child) => child.textContent?.startsWith('Export image') === true,
      )
      const closeIndex = children.findIndex(
        (child) => child.textContent?.startsWith('Close document') === true,
      )

      expect(closeIndex).toBeGreaterThan(exportIndex)
      expect(children[closeIndex - 1]).toHaveAttribute('role', 'separator')
    })

    it('opens the canvas size of a document from the Edit menu', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const edit = await openMenu(user, 'Edit')
      expect(itemLabels(edit)).toEqual([
        'Undo',
        'Redo',
        'Delete selected pixels',
        'Add pixel layer',
        'Add document layer…',
        'Add workflow layer…',
        'Add mask layer',
        'Add gradient layer',
        'Add colour layer',
        'Insert image',
        'Insert workflow…',
        'Replace image',
        'Canvas size…',
        'Show original',
        'Add LUT',
        'AI tools…',
      ])
      await user.click(
        within(edit).getByRole('menuitem', { name: /Canvas size/ }),
      )

      expect(useUiStore.getState().activeTool).toBe(Tool.Document)
    })

    it('offers neither undo nor redo for a document with no history', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const edit = await openMenu(user, 'Edit')

      for (const name of ['Undo', 'Redo']) {
        expect(within(edit).getByRole('menuitem', { name })).toHaveAttribute(
          'aria-disabled',
          'true',
        )
      }
      expect(
        within(edit).getByRole('menuitemcheckbox', { name: 'Show original' }),
      ).toHaveAttribute('aria-disabled', 'true')
    })

    it('undoes and redoes through the server on the revision it last confirmed', async () => {
      vi.mocked(getDocument).mockResolvedValue({
        ...documentView([BLUR]),
        revision: 3,
        ...withHistory([addedStepEntry(BLUR, 1)]),
      })
      vi.mocked(undoDocument).mockResolvedValue({
        ...documentView(),
        revision: 4,
        ...withHistory([], [addedStepEntry(BLUR, 1)]),
      })
      vi.mocked(redoDocument).mockResolvedValue({
        ...documentView([BLUR]),
        revision: 5,
        ...withHistory([addedStepEntry(BLUR, 1)]),
      })
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      let edit = await openMenu(user, 'Edit')
      expect(within(edit).getByText('Ctrl+Z')).toBeVisible()
      await user.click(within(edit).getByRole('menuitem', { name: 'Undo' }))
      expect(undoDocument).toHaveBeenCalledWith(DOCUMENT_ID, 3)

      await waitFor(() => {
        expect(
          documentSession(usePipelineStore.getState(), DOCUMENT_ID)?.confirmed
            .revision,
        ).toBe(4)
      })
      edit = await openMenu(user, 'Edit')
      await user.click(within(edit).getByRole('menuitem', { name: 'Redo' }))
      expect(redoDocument).toHaveBeenCalledWith(DOCUMENT_ID, 4)
    })

    it('compares with the original', async () => {
      class LoadingImage {
        onload: (() => void) | null = null
        naturalWidth = 10
        naturalHeight = 10
        set src(_value: string) {
          queueMicrotask(() => this.onload?.())
        }
      }
      vi.stubGlobal('Image', LoadingImage)
      vi.mocked(waitForJob).mockResolvedValue(previewJob())
      vi.mocked(getDocument).mockResolvedValue(documentView([BLUR]))
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('img', { name: 'one.png' })
      const originalUrl = `/api/sources/source-${DOCUMENT_ID}`
      await screen.findByRole('dialog', { name: 'Tools' })

      const edit = await openMenu(user, 'Edit')
      await user.click(
        within(edit).getByRole('menuitemcheckbox', { name: 'Show original' }),
      )
      await waitFor(() =>
        expect(screen.getByRole('img', { name: 'one.png' })).toHaveAttribute(
          'src',
          originalUrl,
        ),
      )
      expect(useUiStore.getState().showOriginal[DOCUMENT_ID]).toBe(true)

      const again = await openMenu(user, 'Edit')
      const toggle = within(again).getByRole('menuitemcheckbox', {
        name: 'Show original',
      })
      expect(toggle).toBeChecked()
      await user.click(toggle)
      expect(useUiStore.getState().showOriginal[DOCUMENT_ID]).toBe(false)
      vi.unstubAllGlobals()
    })

    it('saves the document as a file from File, and says so', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      vi.mocked(downloadDocument).mockImplementation(
        async (_id, onProgress) => {
          onProgress({ loaded: 1024, total: 2048 })
          return 'kant.lemon'
        },
      )
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const file = await openMenu(user, 'File')
      await user.click(
        within(file).getByRole('menuitem', { name: 'Export document…' }),
      )

      expect(downloadDocument).toHaveBeenCalledWith(
        DOCUMENT_ID,
        expect.any(Function),
      )
      expect(await screen.findByText('Saved “kant.lemon”.')).toBeInTheDocument()
    })

    it('shows how far a save has got', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      vi.mocked(downloadDocument).mockImplementation(
        (_id, onProgress) =>
          new Promise<string>(() => {
            onProgress({ loaded: 1024, total: 2048 })
          }),
      )
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const file = await openMenu(user, 'File')
      await user.click(
        within(file).getByRole('menuitem', { name: 'Export document…' }),
      )

      expect(
        await screen.findByText('Saving the document… 1 KB of 2 KB'),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('progressbar', { name: 'Saving the document' }),
      ).toHaveValue(0.5)
    })

    it('says why a save failed in the alert that floats over the page', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      vi.mocked(downloadDocument).mockRejectedValue(
        new Error('That image does not exist.'),
      )
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const file = await openMenu(user, 'File')
      await user.click(
        within(file).getByRole('menuitem', { name: 'Export document…' }),
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'That image does not exist.',
      )
    })

    it('says a document is being opened while its file is sent', async () => {
      vi.mocked(importDocument).mockReturnValue(new Promise(() => {}))
      const user = userEvent.setup()
      await renderApp()

      await user.upload(
        await screen.findByLabelText('Choose a document file'),
        new File(['x'], 'a.lemon', { type: 'application/zip' }),
      )

      expect(
        await screen.findByText('Opening the document…'),
      ).toBeInTheDocument()
    })

    it('opens a document file as a new document from File', async () => {
      const opened = documentView([], 'imported-1', 'imported.png')
      vi.mocked(importDocument).mockResolvedValue(opened)
      vi.mocked(getDocument).mockResolvedValue(opened)
      const user = userEvent.setup()
      const { router } = await renderApp()

      await user.upload(
        await screen.findByLabelText('Choose a document file'),
        new File(['x'], 'a.lemon', { type: 'application/zip' }),
      )

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/documents/imported-1')
      })
      expect(
        screen.queryByText('Opening the document…'),
      ).not.toBeInTheDocument()
    })

    it('shows the Export panel from File and each panel from View', async () => {
      vi.mocked(getDocument).mockResolvedValue(documentView())
      const user = userEvent.setup()
      await renderApp(`/documents/${DOCUMENT_ID}`)
      await screen.findByRole('dialog', { name: 'Tools' })

      const file = await openMenu(user, 'File')
      await user.click(
        within(file).getByRole('menuitem', { name: 'Export image' }),
      )
      expect(useUiStore.getState().activeTool).toBe(Tool.Export)

      for (const [name, tool] of [
        ['Tools', Tool.Tools],
        ['Options', Tool.Options],
        ['Results', Tool.Results],
        ['Export', Tool.Export],
      ] as const) {
        const view = await openMenu(user, 'View')
        await user.click(within(view).getByRole('menuitem', { name }))
        expect(useUiStore.getState().activeTool).toBe(tool)
      }
    })
  })

  describe('on a workflow’s page', () => {
    const WORKFLOW_ID = 'w1'

    beforeEach(() => {
      vi.mocked(getWorkflow).mockResolvedValue(workflowView(WORKFLOW_ID))
      vi.mocked(listRuns).mockResolvedValue(runPage())
      vi.mocked(requestWorkflowThumbnails).mockReturnValue(
        new Promise(() => undefined),
      )
      vi.mocked(requestWorkflowPreview).mockReturnValue(
        new Promise(() => undefined),
      )
    })

    it('offers the edits and panels a workflow has, and hides a document’s', async () => {
      const user = userEvent.setup()
      await renderApp(`/workflows/${WORKFLOW_ID}`)
      await screen.findByRole('region', { name: 'Side panel' })

      const edit = await openMenu(user, 'Edit')
      expect(itemLabels(edit)).toEqual([
        'Undo',
        'Redo',
        'Add pixel layer',
        'Add document layer…',
        'Add workflow layer…',
        'Add mask layer',
        'Add gradient layer',
        'Add colour layer',
        'Canvas size…',
        'Add LUT',
        'AI tools…',
      ])
      await user.keyboard('{Escape}')

      const view = await openMenu(user, 'View')
      expect(itemLabels(view)).toEqual([
        'Options',
        'Tools',
        'Editor',
        'Library',
        'LUTs',
        'Workflow',
        'Run panel',
        'Sidebar',
        'Step preview',
      ])
      for (const item of within(view).getAllByRole('menuitem')) {
        expect(item, item.textContent ?? '').toHaveAttribute(
          'data-inset',
          'true',
        )
      }
      await user.keyboard('{Escape}')

      const file = await openMenu(user, 'File')
      expect(
        within(file).queryByRole('menuitem', { name: /Export/ }),
      ).not.toBeInTheDocument()
      expect(
        within(file).getByRole('menuitem', { name: /Close document/ }),
      ).toBeVisible()
    })

    it('adds a LUT step to a workflow from the Edit menu (LUT decision 5)', async () => {
      const user = userEvent.setup()
      await renderApp(`/workflows/${WORKFLOW_ID}`)
      await screen.findByRole('region', { name: 'Side panel' })

      const edit = await openMenu(user, 'Edit')
      await user.click(within(edit).getByRole('menuitem', { name: 'Add LUT' }))

      await waitFor(() => {
        expect(changeWorkflow).toHaveBeenCalledWith(
          WORKFLOW_ID,
          expect.objectContaining({
            change: expect.objectContaining({
              type: 'add-step',
              step: expect.objectContaining({ kind: 'lut' }),
            }),
          }),
        )
      })
    })

    it('shows the canvas size of a workflow from the Edit menu', async () => {
      const user = userEvent.setup()
      await renderApp(`/workflows/${WORKFLOW_ID}`)
      await screen.findByRole('region', { name: 'Side panel' })

      const edit = await openMenu(user, 'Edit')
      const item = within(edit).getByRole('menuitem', { name: /Canvas size/ })
      expect(item).toHaveTextContent('Alt+C')
      await user.click(item)

      expect(useUiStore.getState().workflowFocus[WORKFLOW_ID]).toBe('canvas')
      expect(useUiStore.getState().activeTool).toBe(Tool.Options)
    })

    it('shows and hides the step preview from the View menu', async () => {
      const user = userEvent.setup()
      await renderApp(`/workflows/${WORKFLOW_ID}`)
      expect(
        await screen.findByRole('region', { name: 'Side panel' }),
      ).toBeVisible()

      let view = await openMenu(user, 'View')
      const toggle = within(view).getByRole('menuitemcheckbox', {
        name: 'Step preview',
      })
      expect(toggle).toBeChecked()
      await user.click(toggle)

      expect(useUiStore.getState().workflowSidePanelOpen).toBe(false)
      expect(
        screen.queryByRole('region', { name: 'Side panel' }),
      ).not.toBeInTheDocument()

      view = await openMenu(user, 'View')
      await user.click(
        within(view).getByRole('menuitemcheckbox', { name: 'Step preview' }),
      )
      expect(
        await screen.findByRole('region', { name: 'Side panel' }),
      ).toBeVisible()
    })

    it('opens the side panel on its Runs tab from View, ticking Run panel instead of Step preview', async () => {
      const user = userEvent.setup()
      await renderApp(`/workflows/${WORKFLOW_ID}`)
      await screen.findByRole('region', { name: 'Side panel' })

      let view = await openMenu(user, 'View')
      await user.click(
        within(view).getByRole('menuitemcheckbox', { name: 'Run panel' }),
      )

      expect(
        await screen.findByRole('tab', { name: 'Runs', selected: true }),
      ).toBeVisible()
      view = await openMenu(user, 'View')
      expect(
        within(view).getByRole('menuitemcheckbox', { name: 'Run panel' }),
      ).toBeChecked()
      expect(
        within(view).getByRole('menuitemcheckbox', { name: 'Step preview' }),
      ).not.toBeChecked()
    })
  })
})
