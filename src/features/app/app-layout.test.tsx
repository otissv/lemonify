import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  deleteDocument,
  getDocument,
  changeDocument,
  listDocuments,
  updateDocument,
} from '@/features/documents/documents-client'
import type { DocumentSummary } from '@/features/documents/document'
import { documentLists } from '@/features/documents/documents-queries'
import { downloadDocument } from '@/features/documents/download-document'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { waitForJob } from '@/features/jobs/follow-job'
import {
  requestPreview,
  requestThumbnails,
  requestWorkflowThumbnails,
} from '@/features/render/render-functions'
import {
  deleteWorkflow,
  getWorkflow,
  listWorkflows,
  updateWorkflow,
} from '@/features/workflows/workflows-client'
import { PREFERENCES_STORAGE_KEY, useUiStore } from '@/store/ui-store'
import {
  documentView,
  previewJob,
  documentPage,
} from '@/test/document-fixtures'
import { workflowView, workflowPage } from '@/test/workflow-fixtures'
import { renderApp } from '@/test/render-app'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  getDocument: vi.fn(),
  createDocument: vi.fn(),
  deleteDocument: vi.fn(),
  updateDocument: vi.fn(),
  changeDocument: vi.fn(),
  undoDocument: vi.fn(),
  redoDocument: vi.fn(),
}))
vi.mock('@/features/workflows/workflows-client', () => ({
  listWorkflows: vi.fn(),
  getWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  updateWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
  requestPreview: vi.fn(),
  requestThumbnails: vi.fn(),
  requestWorkflowThumbnails: vi.fn(),
  requestAiStep: vi.fn(),
}))
vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))
vi.mock('@/features/documents/download-document', () => ({
  downloadDocument: vi.fn(),
}))

const FIRST_ID = '6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b11'
const SECOND_ID = '7a2d7d5f-1f54-4b9a-8b68-3e3a1a9a3c22'

function summary(id: string, name: string): DocumentSummary {
  const { source } = documentView([], id, name)
  return {
    id,
    name,
    source,
    revision: 0,
    detailsRevision: 0,
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

const FIRST = summary(FIRST_ID, 'one.png')
const SECOND = summary(SECOND_ID, 'two.png')

function sidebar(): HTMLElement {
  const element = document.querySelector<HTMLElement>(
    '[data-slot="sidebar"][data-state]',
  )
  if (!element) throw new Error('Sidebar is not rendered')
  return element
}

/** jsdom has no drag data, so this holds what is set on the drag. */
function dragData(): DataTransfer {
  const data = new Map<string, string>()
  return {
    get types() {
      return [...data.keys()]
    },
    setData: (type: string, value: string) => {
      data.set(type, value)
    },
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: 'uninitialized',
    dropEffect: 'none',
  } as unknown as DataTransfer
}

/** The part of a document's item that is dragged to reorder it. */
function handleOf(name: string): HTMLElement {
  const handle = documentLink(name).parentElement
  if (!handle) throw new Error(`No row for ${name}.`)
  return handle
}

/** The page of the person's images in the sidebar. */
function openImages(): HTMLElement {
  return screen.getByRole('list', { name: 'Open images' })
}

function documentLink(name: string): HTMLElement {
  return screen.getByRole('link', { name })
}

describe('AppLayout', () => {
  beforeEach(() => {
    localStorage.clear()
    resetStores()
    vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
    vi.mocked(getWorkflow).mockImplementation(async (id) =>
      workflowView(id, 'Web sizes'),
    )
    vi.mocked(listDocuments).mockResolvedValue(documentPage())
    vi.mocked(requestPreview).mockResolvedValue({ id: 'p' } as never)
    vi.mocked(requestThumbnails).mockResolvedValue({ id: 't' } as never)
    vi.mocked(requestWorkflowThumbnails).mockResolvedValue({
      id: 'wt',
    } as never)
    vi.mocked(waitForJob).mockResolvedValue(previewJob())
    vi.mocked(getDocument).mockImplementation((id) =>
      Promise.resolve(
        documentView([], id, id === FIRST_ID ? 'one.png' : 'two.png'),
      ),
    )
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('restores the preferences kept in this browser', async () => {
    localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({ state: { recentUpscaleModels: ['waifu'] }, version: 0 }),
    )

    await renderApp()

    await waitFor(() => {
      expect(useUiStore.getState().recentUpscaleModels).toEqual(['waifu'])
    })
  })

  it('puts the sidebar at the width kept in this browser without animating it there, and animates it again after', async () => {
    localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({ state: { sidebarWidth: 364 }, version: 0 }),
    )
    const frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => {
      frames.push(frame)
      return frames.length
    })
    const wrapper = (): HTMLElement | null =>
      document.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')

    await renderApp()
    await waitFor(() => {
      expect(wrapper()?.style.getPropertyValue('--sidebar-width')).toBe('364px')
    })
    expect(wrapper()).toHaveAttribute('data-settling')

    act(() => {
      for (const frame of frames.splice(0)) frame(0)
    })
    expect(wrapper()).toHaveAttribute('data-settling')
    act(() => {
      for (const frame of frames.splice(0)) frame(0)
    })
    expect(wrapper()).not.toHaveAttribute('data-settling')
  })

  it('follows a preference changed in another tab of this browser', async () => {
    await renderApp()
    await waitFor(() => {
      expect(useUiStore.persist.hasHydrated()).toBe(true)
    })

    const value = JSON.stringify({
      state: { recentUpscaleModels: [], overlayGuide: 'golden-spiral' },
      version: 0,
    })
    localStorage.setItem(PREFERENCES_STORAGE_KEY, value)
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: PREFERENCES_STORAGE_KEY,
        newValue: value,
      }),
    )

    await waitFor(() => {
      expect(useUiStore.getState().overlayGuide).toBe('golden-spiral')
    })
  })

  it('ignores storage changes that are not its preferences', async () => {
    await renderApp()
    await waitFor(() => {
      expect(useUiStore.persist.hasHydrated()).toBe(true)
    })
    const rehydrate = vi.spyOn(useUiStore.persist, 'rehydrate')

    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }))

    expect(rehydrate).not.toHaveBeenCalled()
    rehydrate.mockRestore()
  })

  describe('sidebar button in the layer toolbar', () => {
    it('is the first button of the layer toolbar on a document page, and the sidebar has no tab on its edge there', async () => {
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)
      const toolbar = await screen.findByRole('toolbar', {
        name: 'Layer tools',
      })

      const hide = within(toolbar).getAllByRole('button').at(0)
      expect(hide).toHaveAccessibleName('Hide sidebar')
      expect(
        screen.getAllByRole('button', { name: 'Hide sidebar' }),
      ).toHaveLength(1)
      if (hide === undefined) throw new Error('No button.')
      await user.click(hide)

      expect(useUiStore.getState().sidebarOpen).toBe(false)
      const show = within(toolbar).getByRole('button', { name: 'Show sidebar' })
      expect(show).toHaveAttribute('aria-expanded', 'false')
      await user.click(show)

      expect(useUiStore.getState().sidebarOpen).toBe(true)
    })
  })

  describe('resizing the sidebar', () => {
    function handle(): HTMLElement {
      return screen.getByRole('separator', { name: 'Resize sidebar' })
    }

    function wrapperWidth(): string | undefined {
      return document
        .querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')
        ?.style.getPropertyValue('--sidebar-width')
    }

    it('drags the edge to a new width, which this browser remembers', async () => {
      await renderApp('/library')
      expect(handle()).toHaveAttribute('aria-orientation', 'vertical')
      expect(handle()).toHaveAttribute('aria-valuenow', '256')
      expect(wrapperWidth()).toBe('256px')

      fireEvent.pointerDown(handle(), {
        clientX: 1000,
        pointerId: 1,
        button: 0,
      })
      fireEvent.pointerMove(handle(), { clientX: 900, pointerId: 1 })
      fireEvent.pointerUp(handle(), { clientX: 900, pointerId: 1 })

      expect(useUiStore.getState().sidebarWidth).toBe(356)
      expect(useUiStore.getState().sidebarOpen).toBe(true)
      expect(handle()).toHaveAttribute('aria-valuenow', '356')
      expect(wrapperWidth()).toBe('356px')
      expect(
        JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}').state
          .sidebarWidth,
      ).toBe(356)
    })

    it('turns off the sliding animation only while dragging', async () => {
      await renderApp('/library')
      const wrapper = document.querySelector('[data-slot="sidebar-wrapper"]')

      fireEvent.pointerDown(handle(), {
        clientX: 1000,
        pointerId: 1,
        button: 0,
      })
      fireEvent.pointerMove(handle(), { clientX: 990, pointerId: 1 })
      expect(wrapper).toHaveAttribute('data-resizing', 'true')
      fireEvent.pointerUp(handle(), { clientX: 990, pointerId: 1 })

      expect(wrapper).not.toHaveAttribute('data-resizing')
    })

    it('still hides the sidebar when the edge is clicked without dragging', async () => {
      await renderApp('/library')

      fireEvent.pointerDown(handle(), {
        clientX: 1000,
        pointerId: 1,
        button: 0,
      })
      fireEvent.pointerUp(handle(), { clientX: 1001, pointerId: 1 })
      fireEvent.click(handle())

      expect(useUiStore.getState().sidebarOpen).toBe(false)
      expect(useUiStore.getState().sidebarWidth).toBe(256)
    })

    it('resizes from the keyboard', async () => {
      const user = userEvent.setup()
      await renderApp('/library')

      handle().focus()
      await user.keyboard('{ArrowLeft}')

      expect(useUiStore.getState().sidebarWidth).toBe(272)
    })
  })

  describe('sidebar edge button', () => {
    it('collapses and brings back the sidebar from a tab on its edge', async () => {
      const user = userEvent.setup()
      await renderApp('/library')
      expect(useUiStore.getState().sidebarOpen).toBe(true)

      const hide = screen.getByRole('button', { name: 'Hide sidebar' })
      expect(hide).toHaveAttribute('aria-expanded', 'true')
      expect(hide.closest('header')).toBeNull()
      expect(hide).toHaveClass('size-8')
      await user.click(hide)

      expect(useUiStore.getState().sidebarOpen).toBe(false)
      const show = screen.getByRole('button', { name: 'Show sidebar' })
      expect(show).toHaveAttribute('aria-expanded', 'false')
      await user.click(show)

      expect(useUiStore.getState().sidebarOpen).toBe(true)
    })
  })

  describe('sidebar', () => {
    it('is expanded on the right', async () => {
      await renderApp('/library')

      expect(sidebar()).toHaveAttribute('data-state', 'expanded')
      expect(sidebar()).toHaveAttribute('data-side', 'right')
    })

    it('shows no branding', async () => {
      await renderApp('/library')

      expect(sidebar()).not.toHaveTextContent('Lemonify')
      expect(
        sidebar().querySelector('[data-slot="sidebar-header"]'),
      ).not.toBeInTheDocument()
    })

    it('has no tabs, and is not shown on the home page', async () => {
      await renderApp()

      expect(document.querySelector('[data-slot="sidebar"]')).toBeNull()
      expect(screen.queryByRole('tab', { name: 'Editor' })).toBeNull()
    })

    it('is empty on the library page', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      await renderApp('/library')

      expect(within(sidebar()).queryByRole('link')).toBeNull()
      expect(within(sidebar()).queryByRole('searchbox')).toBeNull()
      expect(within(sidebar()).queryByRole('tab')).toBeNull()
    })

    it('shows only the workflows on a workflow’s page', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      vi.mocked(listWorkflows).mockResolvedValue(
        workflowPage(workflowView('w1', 'Sizes')),
      )
      await renderApp('/workflows/w1')

      expect(
        await within(sidebar()).findByRole('link', { name: 'Sizes' }),
      ).toBeVisible()
      expect(
        within(sidebar()).queryByRole('link', { name: 'one.png' }),
      ).toBeNull()
      expect(within(sidebar()).queryByRole('tab')).toBeNull()
    })

    it('lists the documents on a document’s page, with no open buttons and no tabs', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      await renderApp(`/documents/${FIRST_ID}`)
      expect(within(sidebar()).queryByRole('tab')).toBeNull()
      const editor = sidebar().querySelector<HTMLElement>(
        '[data-slot="sidebar-content"]',
      )
      if (editor === null) throw new Error('No sidebar content.')

      expect(
        within(editor).queryByRole('button', { name: 'Open image' }),
      ).not.toBeInTheDocument()
      expect(
        within(editor).queryByRole('button', { name: 'Open library image' }),
      ).not.toBeInTheDocument()
      expect(
        within(editor).getByRole('link', { name: 'one.png' }),
      ).toBeInTheDocument()
    })

    it('lists one link per document, at the address of its page', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      await renderApp(`/documents/${FIRST_ID}`)

      expect(documentLink('one.png')).toHaveAttribute(
        'href',
        `/documents/${FIRST_ID}`,
      )
      expect(documentLink('two.png')).toHaveAttribute(
        'href',
        `/documents/${SECOND_ID}`,
      )
    })

    it('shows document names in the normal text colour, not link blue', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      await renderApp(`/documents/${FIRST_ID}`)

      for (const name of ['one.png', 'two.png']) {
        expect(documentLink(name)).toHaveClass(
          'text-foreground',
          'hover:text-foreground',
        )
      }
    })

    it('marks the document being viewed as active', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      await renderApp(`/documents/${SECOND_ID}`)

      expect(documentLink('two.png')).toHaveAttribute('data-active', 'true')
      expect(documentLink('one.png')).toHaveAttribute('data-active', 'false')
    })

    it('reads the list once, in the order last chosen here, when a document is opened from another page', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      localStorage.setItem(
        'lemonify.list.documents',
        JSON.stringify({ sort: 'name' }),
      )
      const { router } = await renderApp('/library')

      await act(() =>
        router.navigate({ to: '/documents/$id', params: { id: FIRST_ID } }),
      )

      expect(await screen.findByRole('link', { name: 'one.png' })).toBeVisible()
      const lists = vi
        .mocked(listDocuments)
        .mock.calls.filter(([{ limit }]) => limit === 50)
      expect(lists.map(([{ sort }]) => sort)).toEqual(['name'])
      expect(router.state.location).toMatchObject({
        pathname: `/documents/${FIRST_ID}`,
        search: { 'documents.sort': 'name' },
      })
    })

    it('lists the workflows the server holds', async () => {
      vi.mocked(listWorkflows).mockResolvedValue(
        workflowPage(workflowView('w1', 'Saved earlier')),
      )
      await renderApp('/workflows/w1')

      expect(
        within(sidebar()).getByRole('link', { name: 'Saved earlier' }),
      ).toHaveAttribute('href', '/workflows/w1')
    })

    it('has the server search the documents, once the typing pauses, and keeps the search in the address', async () => {
      vi.mocked(listDocuments).mockImplementation(async ({ q }) =>
        documentPage(...[FIRST, SECOND].filter(({ name }) => name.includes(q))),
      )
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${FIRST_ID}`)
      const search = within(sidebar()).getByRole('searchbox', {
        name: 'Search images',
      })

      await user.type(search, 'two')

      await waitFor(() => {
        expect(
          within(openImages()).queryByRole('link', { name: 'one.png' }),
        ).toBeNull()
      })
      expect(documentLink('two.png')).toBeVisible()
      expect(router.state.location.search).toMatchObject({
        'documents.q': 'two',
      })
      expect(listDocuments).toHaveBeenCalledTimes(2)

      await user.clear(search)
      await user.type(search, 'zzz')

      expect(await within(sidebar()).findByRole('status')).toHaveTextContent(
        'No images match “zzz”.',
      )

      await user.clear(search)

      expect(await screen.findByRole('link', { name: 'two.png' })).toBeVisible()
      expect(
        within(openImages()).getByRole('link', { name: 'one.png' }),
      ).toBeVisible()
    })

    it('searches the workflows by name', async () => {
      const all = [workflowView('w1', 'Web sizes'), workflowView('w2', 'Print')]
      vi.mocked(listWorkflows).mockImplementation(async ({ q }) =>
        workflowPage(
          ...all.filter(({ name }) => name.toLowerCase().includes(q)),
        ),
      )
      const user = userEvent.setup()
      const { router } = await renderApp('/workflows/w1')

      await user.type(
        within(sidebar()).getByRole('searchbox', { name: 'Search workflows' }),
        'prin',
      )

      expect(
        await within(sidebar()).findByRole('link', { name: 'Print' }),
      ).toBeVisible()
      await waitFor(() => {
        expect(
          within(screen.getByRole('region', { name: 'Open now' })).getByRole(
            'link',
            { name: 'Web sizes' },
          ),
        ).toBeVisible()
      })
      expect(router.state.location.search).toMatchObject({
        'workflows.q': 'prin',
      })
    })

    it('deletes a document and leaves its page', async () => {
      vi.mocked(listDocuments)
        .mockResolvedValueOnce(documentPage(FIRST))
        .mockResolvedValue(documentPage())
      vi.mocked(deleteDocument).mockResolvedValue(undefined)
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${FIRST_ID}`)

      await user.click(
        screen.getByRole('button', { name: 'More actions for one.png' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Delete document' }),
      )

      expect(deleteDocument).toHaveBeenCalledWith(FIRST_ID)
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/')
      })
      expect(
        screen.queryByRole('link', { name: 'one.png' }),
      ).not.toBeInTheDocument()
    })

    it('opens the next document after deleting the open one', async () => {
      vi.mocked(listDocuments)
        .mockResolvedValueOnce(documentPage(FIRST, SECOND))
        .mockResolvedValue(documentPage(SECOND))
      let finishDelete: () => void = () => {}
      vi.mocked(deleteDocument).mockReturnValue(
        new Promise<undefined>((resolve) => {
          finishDelete = () => resolve(undefined)
        }),
      )
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${FIRST_ID}`)

      await user.click(
        screen.getByRole('button', { name: 'More actions for one.png' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Delete document' }),
      )

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${SECOND_ID}`)
      })
      expect(deleteDocument).toHaveBeenCalledWith(FIRST_ID)

      finishDelete()

      await waitFor(() => {
        expect(screen.queryByRole('link', { name: 'one.png' })).toBeNull()
      })
      expect(router.state.location.pathname).toBe(`/documents/${SECOND_ID}`)
    })

    it('opens the document before when the deleted one was last', async () => {
      vi.mocked(listDocuments)
        .mockResolvedValueOnce(documentPage(FIRST, SECOND))
        .mockResolvedValue(documentPage(FIRST))
      vi.mocked(deleteDocument).mockResolvedValue(undefined)
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${SECOND_ID}`)

      await user.click(
        screen.getByRole('button', { name: 'More actions for two.png' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Delete document' }),
      )

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${FIRST_ID}`)
      })
    })
  })

  describe('the open document when the page of the list leaves it out', () => {
    beforeEach(() => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(SECOND))
    })

    function openNow(): HTMLElement {
      return screen.getByRole('region', { name: 'Open now' })
    }

    async function renameOpenDocument(
      user: ReturnType<typeof userEvent.setup>,
      from: string,
      to: string,
    ): Promise<void> {
      await user.dblClick(
        within(openNow()).getByText(from, { selector: 'span' }),
      )
      await user.keyboard(`${to}{Enter}`)
    }

    it('is shown above the page, with its steps at hand', async () => {
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      const row = await within(sidebar()).findByRole('link', {
        name: 'one.png',
      })
      expect(openNow()).toContainElement(row)
      expect(row).toHaveAttribute('data-active', 'true')
      expect(
        within(openImages()).queryByRole('link', { name: 'one.png' }),
      ).toBeNull()

      await user.click(
        within(openNow()).getByRole('button', {
          name: 'Show steps of one.png',
        }),
      )

      expect(
        within(openNow()).getByRole('button', {
          name: 'Hide steps of one.png',
        }),
      ).toBeVisible()
    })

    it('is shown when no image matches the search', async () => {
      vi.mocked(listDocuments).mockImplementation(async ({ q }) =>
        q === '' ? documentPage(FIRST) : documentPage(),
      )
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.type(
        screen.getByRole('searchbox', { name: 'Search images' }),
        'zzz',
      )

      expect(await within(sidebar()).findByRole('status')).toBeVisible()
      expect(
        within(openNow()).getByRole('link', { name: 'one.png' }),
      ).toBeVisible()
    })

    it('is shown when the list could not be read', async () => {
      vi.mocked(listDocuments).mockRejectedValue(new Error('No connection.'))
      await renderApp(`/documents/${FIRST_ID}`)

      expect(
        await within(sidebar()).findByRole('link', { name: 'one.png' }),
      ).toBeVisible()
    })

    it('is not shown a second time when the page has it', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      await renderApp(`/documents/${FIRST_ID}`)

      expect(
        await within(sidebar()).findAllByRole('link', { name: 'one.png' }),
      ).toHaveLength(1)
      expect(screen.queryByRole('region', { name: 'Open now' })).toBeNull()
    })

    it('shows a new name at once, and the old one again when it is refused', async () => {
      let refuse: (error: Error) => void = () => {}
      vi.mocked(updateDocument).mockReturnValue(
        new Promise((_resolve, reject) => {
          refuse = reject
        }),
      )
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)
      await within(sidebar()).findByRole('link', { name: 'one.png' })

      await renameOpenDocument(user, 'one.png', 'Summer')
      expect(
        await within(openNow()).findByRole('link', { name: 'Summer' }),
      ).toBeVisible()

      refuse(new Error('Enter a name.'))
      expect(
        await within(openNow()).findByRole('link', { name: 'one.png' }),
      ).toBeVisible()
      expect(within(openNow()).getByRole('alert')).toHaveTextContent(
        'Enter a name.',
      )
    })

    it('makes a second new name on the revision the first one left', async () => {
      let saveFirst: () => void = () => {}
      vi.mocked(updateDocument)
        .mockReturnValueOnce(
          new Promise((resolve) => {
            saveFirst = () =>
              resolve({ ...FIRST, name: 'Summer', detailsRevision: 1 })
          }),
        )
        .mockResolvedValue({ ...FIRST, name: 'Autumn', detailsRevision: 2 })
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)
      await within(sidebar()).findByRole('link', { name: 'one.png' })

      await renameOpenDocument(user, 'one.png', 'Summer')
      await within(openNow()).findByRole('link', { name: 'Summer' })
      await renameOpenDocument(user, 'Summer', 'Autumn')
      saveFirst()

      await waitFor(() => {
        expect(updateDocument).toHaveBeenLastCalledWith(FIRST_ID, {
          detailsRevision: 1,
          name: 'Autumn',
        })
      })
      expect(
        await within(openNow()).findByRole('link', { name: 'Autumn' }),
      ).toBeVisible()
    })

    it('opens the first document of the page after it is deleted', async () => {
      vi.mocked(deleteDocument).mockResolvedValue(undefined)
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${FIRST_ID}`)

      await user.click(
        await screen.findByRole('button', { name: 'More actions for one.png' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Delete document' }),
      )

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${SECOND_ID}`)
      })
      await waitFor(() => {
        expect(deleteDocument).toHaveBeenCalledWith(FIRST_ID)
      })
      expect(screen.queryByRole('region', { name: 'Open now' })).toBeNull()
    })
  })

  it('says why a document could not be deleted, and puts it back in the list', async () => {
    vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
    let refuse: (error: Error) => void = () => {}
    vi.mocked(deleteDocument).mockReturnValue(
      new Promise((_resolve, reject) => {
        refuse = reject
      }),
    )
    const user = userEvent.setup()
    await renderApp(`/documents/${FIRST_ID}`)

    await user.click(
      screen.getByRole('button', { name: 'More actions for two.png' }),
    )
    await user.click(
      await screen.findByRole('menuitem', { name: 'Delete document' }),
    )

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'two.png' })).toBeNull()
    })
    refuse(new Error('No connection.'))

    expect(await within(sidebar()).findByRole('alert')).toHaveTextContent(
      'No connection.',
    )
    expect(documentLink('two.png')).toBeVisible()
  })

  describe('workflows in the sidebar', () => {
    async function showWorkflows(
      path = '/workflows/w1',
      others: ReadonlyArray<ReturnType<typeof workflowView>> = [],
    ) {
      vi.mocked(listWorkflows).mockResolvedValue(
        workflowPage(workflowView('w1', 'Web sizes'), ...others),
      )
      const user = userEvent.setup()
      const rendered = await renderApp(path)
      return { user, ...rendered }
    }

    it('renames a workflow in place on a double-click, and saves it on Enter', async () => {
      vi.mocked(updateWorkflow).mockResolvedValue({
        ...workflowView('w1', 'Resize'),
      })
      const { user } = await showWorkflows()

      await user.dblClick(
        within(sidebar()).getByText('Web sizes', { selector: 'span' }),
      )
      await user.keyboard('Resize{Enter}')

      expect(updateWorkflow).toHaveBeenCalledWith('w1', {
        detailsRevision: 0,
        name: 'Resize',
      })
    })

    it('shows the new name at once, before the server has answered', async () => {
      vi.mocked(updateWorkflow).mockReturnValue(new Promise(() => {}))
      const { user } = await showWorkflows()

      await user.dblClick(
        within(sidebar()).getByText('Web sizes', { selector: 'span' }),
      )
      await user.keyboard('Resize{Enter}')

      expect(
        await within(sidebar()).findByText('Resize', { selector: 'span' }),
      ).toBeVisible()
    })

    it('goes back to the old name, and says why, when another workflow has the new one', async () => {
      vi.mocked(updateWorkflow).mockRejectedValue(
        new Error('A workflow with this name already exists.'),
      )
      const { user } = await showWorkflows('/workflows/w1', [
        workflowView('w2', 'Thumbnails'),
      ])

      await user.dblClick(
        within(sidebar()).getByText('Web sizes', { selector: 'span' }),
      )
      await user.keyboard('thumbnails{Enter}')

      expect(await within(sidebar()).findByRole('alert')).toHaveTextContent(
        'A workflow with this name already exists.',
      )
      expect(
        within(sidebar()).getByText('Web sizes', { selector: 'span' }),
      ).toBeVisible()
    })

    it('shows why a rename failed', async () => {
      vi.mocked(updateWorkflow).mockRejectedValue(new Error('Name taken.'))
      const { user } = await showWorkflows()

      await user.dblClick(
        within(sidebar()).getByText('Web sizes', { selector: 'span' }),
      )
      await user.keyboard('Other{Enter}')

      expect(await within(sidebar()).findByRole('alert')).toHaveTextContent(
        'Name taken.',
      )
    })

    it('deletes a workflow, forgets it and leaves its page', async () => {
      vi.mocked(deleteWorkflow).mockResolvedValue(undefined)
      const { user, router } = await showWorkflows('/workflows/w1')

      await user.click(screen.getByRole('button', { name: 'Delete Web sizes' }))

      expect(deleteWorkflow).toHaveBeenCalledWith('w1')
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/')
      })
    })

    it('expands to show a preview of the output when nothing is selected', async () => {
      const { user } = await showWorkflows()
      const bar = sidebar()
      const panel = within(bar)
      const preview = () =>
        bar.querySelector('[data-slot="workflow-sidebar-preview"]')

      expect(preview()).not.toBeInTheDocument()
      await user.click(
        panel.getByRole('button', { name: 'Show preview of Web sizes' }),
      )
      await waitFor(() => {
        expect(preview()).toBeInTheDocument()
      })
      expect(getWorkflow).toHaveBeenCalled()
    })
  })

  describe('renaming a document', () => {
    it('edits the name in place on a double-click, and saves it on Enter', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      vi.mocked(updateDocument).mockResolvedValue({
        ...FIRST,
        name: 'Summer',
        detailsRevision: 1,
      })
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.dblClick(screen.getByText('one.png', { selector: 'span' }))
      await user.keyboard('Summer{Enter}')

      expect(updateDocument).toHaveBeenCalledWith(FIRST_ID, {
        detailsRevision: 0,
        name: 'Summer',
      })
      await waitFor(() => {
        expect(
          screen.queryByRole('textbox', { name: 'Document name' }),
        ).not.toBeInTheDocument()
      })
    })

    it('shows the new name at once, before the server has answered', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      vi.mocked(updateDocument).mockReturnValue(new Promise(() => {}))
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.dblClick(screen.getByText('one.png', { selector: 'span' }))
      await user.keyboard('  Summer {Enter}')

      expect(await screen.findByRole('link', { name: 'Summer' })).toBeVisible()
      expect(screen.queryByRole('link', { name: 'one.png' })).toBeNull()
    })

    it('starts editing on F2, so the keyboard can rename too', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      screen.getByRole('link', { name: 'one.png' }).focus()
      await user.keyboard('{F2}')

      expect(
        await screen.findByRole('textbox', { name: 'Document name' }),
      ).toHaveFocus()
    })

    it('leaves the name alone on Escape', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.dblClick(screen.getByText('one.png', { selector: 'span' }))
      await user.keyboard('Summer{Escape}')

      expect(updateDocument).not.toHaveBeenCalled()
      expect(screen.getByRole('link', { name: 'one.png' })).toBeVisible()
    })

    it('says why a name could not be saved, and keeps the old one', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      vi.mocked(updateDocument).mockRejectedValue(new Error('Enter a name.'))
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.dblClick(screen.getByText('one.png', { selector: 'span' }))
      await user.keyboard('Summer{Enter}')

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Enter a name.',
      )
      expect(screen.getByRole('link', { name: 'one.png' })).toBeVisible()
    })
  })

  it('has the menu bar across the top of every page, and in no floating panel', async () => {
    await renderApp()

    const banner = await screen.findByRole('banner')
    expect(
      within(banner).getByRole('menubar', { name: 'Application' }),
    ).toBeVisible()
    expect(screen.getAllByRole('menubar')).toHaveLength(1)
    expect(
      banner.compareDocumentPosition(screen.getByRole('main')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.getByRole('main').className).not.toMatch(/\bp-\d/)
    expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull()
  })

  describe('reordering documents', () => {
    const THIRD_ID = '8b3e8e6a-2a65-4c0b-9c79-4f4b2b0b4d33'
    const THIRD = summary(THIRD_ID, 'three.png')

    function names(): string[] {
      return within(screen.getByRole('list', { name: 'Open images' }))
        .getAllByRole('link')
        .map((link) => link.textContent ?? '')
    }

    function rowOf(name: string): HTMLElement {
      const row = documentLink(name).closest('li')
      if (!row) throw new Error(`No row for ${name}.`)
      return row
    }

    beforeEach(() => {
      vi.mocked(listDocuments).mockResolvedValue(
        documentPage(FIRST, SECOND, THIRD),
      )
      vi.mocked(updateDocument)
        .mockResolvedValueOnce({ ...SECOND, detailsRevision: 1 })
        .mockResolvedValue({ ...SECOND, detailsRevision: 2 })
    })

    it('moves a document up and down with Alt and the arrow keys, and saves it', async () => {
      await renderApp(`/documents/${FIRST_ID}`)

      fireEvent.keyDown(documentLink('two.png'), {
        key: 'ArrowUp',
        altKey: true,
      })

      await waitFor(() => {
        expect(names()).toEqual(['two.png', 'one.png', 'three.png'])
      })
      expect(updateDocument).toHaveBeenCalledWith(SECOND_ID, {
        detailsRevision: 0,
        place: { before: FIRST_ID },
      })

      fireEvent.keyDown(documentLink('two.png'), {
        key: 'ArrowDown',
        altKey: true,
      })

      await waitFor(() => {
        expect(names()).toEqual(['one.png', 'two.png', 'three.png'])
      })
      await waitFor(() => {
        expect(updateDocument).toHaveBeenLastCalledWith(SECOND_ID, {
          detailsRevision: 1,
          place: { after: FIRST_ID },
        })
      })
    })

    it('does not move the first document up or the last one down', async () => {
      await renderApp(`/documents/${FIRST_ID}`)

      fireEvent.keyDown(documentLink('one.png'), {
        key: 'ArrowUp',
        altKey: true,
      })
      fireEvent.keyDown(documentLink('three.png'), {
        key: 'ArrowDown',
        altKey: true,
      })

      expect(updateDocument).not.toHaveBeenCalled()
    })

    it('leaves the arrow keys alone without Alt', async () => {
      await renderApp(`/documents/${FIRST_ID}`)

      const handled = fireEvent.keyDown(documentLink('two.png'), {
        key: 'ArrowUp',
      })

      expect(handled).toBe(true)
      expect(updateDocument).not.toHaveBeenCalled()
    })

    it('moves a document to where another is dropped on it', async () => {
      await renderApp(`/documents/${FIRST_ID}`)

      const dataTransfer = dragData()
      fireEvent.dragStart(handleOf('three.png'), { dataTransfer })
      fireEvent.dragOver(rowOf('one.png'), { dataTransfer })
      fireEvent.drop(rowOf('one.png'), { dataTransfer })

      await waitFor(() => {
        expect(names()).toEqual(['three.png', 'one.png', 'two.png'])
      })
      expect(updateDocument).toHaveBeenCalledWith(THIRD_ID, {
        detailsRevision: 0,
        place: { before: FIRST_ID },
      })
    })

    it('shows the document being dragged as faded, until it is dropped or let go', async () => {
      await renderApp(`/documents/${FIRST_ID}`)

      fireEvent.dragStart(handleOf('two.png'), { dataTransfer: dragData() })
      expect(handleOf('two.png')).toHaveClass('opacity-50')

      fireEvent.dragEnd(handleOf('two.png'))
      expect(handleOf('two.png')).not.toHaveClass('opacity-50')
      expect(updateDocument).not.toHaveBeenCalled()
    })

    it('ignores something dragged in that is not a document', async () => {
      await renderApp(`/documents/${FIRST_ID}`)

      const dataTransfer = dragData()
      const accepted = fireEvent.dragOver(rowOf('one.png'), { dataTransfer })
      fireEvent.drop(rowOf('one.png'), { dataTransfer })

      expect(accepted).toBe(true)
      expect(updateDocument).not.toHaveBeenCalled()
    })

    it('puts the order back and says so when it could not be saved', async () => {
      vi.mocked(updateDocument)
        .mockReset()
        .mockRejectedValue(new Error('Offline.'))
      await renderApp(`/documents/${FIRST_ID}`)

      fireEvent.keyDown(documentLink('two.png'), {
        key: 'ArrowUp',
        altKey: true,
      })

      expect(await screen.findByRole('alert')).toHaveTextContent('Offline.')
      expect(names()).toEqual(['one.png', 'two.png', 'three.png'])
    })

    it('is offered only in the person’s own order, and shows the pages before and after', async () => {
      vi.mocked(listDocuments).mockImplementation(async ({ after }) =>
        after === undefined
          ? { items: [FIRST, SECOND], next: 'cursor-2', previous: null }
          : { items: [THIRD], next: null, previous: 'cursor-1' },
      )
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${FIRST_ID}`)

      await user.click(screen.getByRole('button', { name: 'Next' }))
      expect(
        await screen.findByRole('link', { name: 'three.png' }),
      ).toBeVisible()
      expect(router.state.location.search).toMatchObject({
        'documents.after': 'cursor-2',
      })
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()

      await user.click(screen.getByRole('combobox', { name: 'Sort images' }))
      await user.click(await screen.findByRole('option', { name: 'Name' }))
      await waitFor(() => {
        expect(listDocuments).toHaveBeenLastCalledWith(
          { q: '', sort: 'name', limit: 50 },
          expect.anything(),
        )
      })
      await waitFor(() => {
        expect(handleOf('one.png')).toHaveAttribute('draggable', 'false')
      })
    })

    it('follows the order the server lists when another tab changed it', async () => {
      vi.mocked(listDocuments)
        .mockResolvedValueOnce(documentPage(FIRST, SECOND, THIRD))
        .mockResolvedValue(documentPage(SECOND, THIRD, FIRST))
      const { queryClient } = await renderApp(`/documents/${FIRST_ID}`)
      await screen.findByRole('link', { name: 'one.png' })

      await documentLists.changed(queryClient)

      await waitFor(() => {
        expect(names()).toEqual(['two.png', 'three.png', 'one.png'])
      })
    })

    it('cannot be done while the list is filtered, since the list shown is not the whole list', async () => {
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)
      await user.type(
        screen.getByRole('searchbox', { name: 'Search images' }),
        'o',
      )
      await waitFor(() => {
        expect(handleOf('two.png')).toHaveAttribute('draggable', 'false')
      })

      fireEvent.keyDown(documentLink('two.png'), {
        key: 'ArrowUp',
        altKey: true,
      })

      expect(updateDocument).not.toHaveBeenCalled()
    })
  })

  describe('dragging a step onto another document', () => {
    const BLUR = createSharpStep('blur', { sigma: 4 })

    function stepRow(name: string): HTMLElement {
      const row = within(screen.getByRole('list', { name: `Steps of ${name}` }))
        .getByRole('button', { name: 'Blur' })
        .closest('li')
      if (!row) throw new Error('No step row.')
      return row
    }

    function rowOf(name: string): HTMLElement {
      const row = documentLink(name).closest('li')
      if (!row) throw new Error(`No row for ${name}.`)
      return row
    }

    async function show(): Promise<void> {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      vi.mocked(getDocument).mockImplementation((id) =>
        Promise.resolve(
          id === FIRST_ID
            ? documentView([BLUR], FIRST_ID, 'one.png')
            : documentView([], SECOND_ID, 'two.png'),
        ),
      )
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)
      await user.click(
        await screen.findByRole('button', { name: 'Show steps of one.png' }),
      )
      await screen.findByRole('list', { name: 'Steps of one.png' })
    }

    it('adds a copy of the step to the other document', async () => {
      await show()
      vi.mocked(changeDocument).mockResolvedValue(
        documentView([], SECOND_ID, 'two.png'),
      )
      const dataTransfer = dragData()

      fireEvent.dragStart(stepRow('one.png'), { dataTransfer })
      fireEvent.dragOver(rowOf('two.png'), { dataTransfer })
      fireEvent.drop(rowOf('two.png'), { dataTransfer })

      await waitFor(() => {
        expect(changeDocument).toHaveBeenCalledWith(SECOND_ID, {
          revision: 0,
          change: {
            type: 'add-step',
            step: { ...BLUR, id: expect.not.stringMatching(BLUR.id) },
            index: 1,
          },
        })
      })
      expect(
        screen.getByRole('list', { name: 'Steps of one.png' }),
      ).toBeInTheDocument()
    })

    it('shows the document it would be copied to while the step is over it', async () => {
      await show()
      const dataTransfer = dragData()
      fireEvent.dragStart(stepRow('one.png'), { dataTransfer })

      fireEvent.dragOver(rowOf('two.png'), { dataTransfer })
      expect(rowOf('two.png')).toHaveAttribute('data-drop-target', 'true')

      fireEvent.dragLeave(rowOf('two.png'))
      expect(rowOf('two.png')).toHaveAttribute('data-drop-target', 'false')
    })

    it('does not take a step dragged over the document it is from', async () => {
      await show()
      const dataTransfer = dragData()
      fireEvent.dragStart(stepRow('one.png'), { dataTransfer })

      const accepted = fireEvent.dragOver(rowOf('one.png'), { dataTransfer })
      fireEvent.drop(rowOf('one.png'), { dataTransfer })

      expect(accepted).toBe(true)
      expect(rowOf('one.png')).toHaveAttribute('data-drop-target', 'false')
      expect(changeDocument).not.toHaveBeenCalled()
    })

    it('does not mistake a dragged step for a dragged document', async () => {
      await show()
      const dataTransfer = dragData()

      fireEvent.dragStart(stepRow('one.png'), { dataTransfer })

      expect(handleOf('one.png')).not.toHaveClass('opacity-50')
      expect(dataTransfer.getData('application/x-lemonify-document')).toBe('')
      fireEvent.drop(rowOf('two.png'), { dataTransfer })
      expect(updateDocument).not.toHaveBeenCalled()
    })

    it('says why when the other document would not take it', async () => {
      await show()
      vi.mocked(changeDocument).mockRejectedValue(new Error('Not allowed.'))
      const dataTransfer = dragData()

      fireEvent.dragStart(stepRow('one.png'), { dataTransfer })
      fireEvent.drop(rowOf('two.png'), { dataTransfer })

      expect(
        await within(rowOf('two.png')).findByRole('alert'),
      ).toHaveTextContent('Not allowed.')
    })
  })

  describe('a document row', () => {
    it('toggles its steps when the name is clicked', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.click(documentLink('one.png'))
      expect(
        await screen.findByRole('button', { name: 'Hide steps of one.png' }),
      ).toHaveAttribute('aria-expanded', 'true')

      await user.click(documentLink('one.png'))
      expect(
        await screen.findByRole('button', { name: 'Show steps of one.png' }),
      ).toHaveAttribute('aria-expanded', 'false')
    })

    it('offers exporting, closing and deleting a document from its More menu', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.click(
        screen.getByRole('button', { name: 'More actions for one.png' }),
      )

      const menu = await screen.findByRole('menu')
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((item) => item.textContent),
      ).toEqual(['Export document…', 'Close document', 'Delete document'])
      expect(
        screen.queryByRole('button', { name: 'Delete one.png' }),
      ).not.toBeInTheDocument()
    })

    it('saves a document as a file from its More menu', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST))
      vi.mocked(downloadDocument).mockResolvedValue('one.lemon')
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.click(
        screen.getByRole('button', { name: 'More actions for one.png' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Export document…' }),
      )

      expect(downloadDocument).toHaveBeenCalledWith(
        FIRST_ID,
        expect.any(Function),
      )
    })

    it('closes the open document from its More menu, keeping it in the list', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${FIRST_ID}`)
      await user.click(documentLink('two.png'))
      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${SECOND_ID}`)
      })

      await user.click(
        screen.getByRole('button', { name: 'More actions for two.png' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Close document' }),
      )

      await waitFor(() => {
        expect(router.state.location.pathname).toBe(`/documents/${FIRST_ID}`)
      })
      expect(useUiStore.getState().visitTrail).not.toContain(SECOND_ID)
      expect(documentLink('two.png')).toBeVisible()
    })

    it('shows the active background behind the whole row, toggle and More menu included', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      await renderApp(`/documents/${FIRST_ID}`)

      const row = documentLink('one.png').parentElement
      expect(row).toHaveAttribute('data-active', 'true')
      expect(row).toHaveClass('data-[active=true]:bg-sidebar-accent')
      expect(
        within(row as HTMLElement).getByRole('button', {
          name: 'Show steps of one.png',
        }),
      ).toBeInTheDocument()
      expect(
        within(row as HTMLElement).getByRole('button', {
          name: 'More actions for one.png',
        }),
      ).toBeInTheDocument()
      expect(documentLink('two.png').parentElement).toHaveAttribute(
        'data-active',
        'false',
      )
    })
  })

  describe('navigating between documents', () => {
    it('shows a document when its sidebar link is clicked', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      const user = userEvent.setup()
      await renderApp(`/documents/${FIRST_ID}`)

      await user.click(documentLink('two.png'))

      expect(
        await screen.findByRole('img', { name: 'two.png' }),
      ).toBeInTheDocument()
    })

    it('returns to the previous document with the back button', async () => {
      vi.mocked(listDocuments).mockResolvedValue(documentPage(FIRST, SECOND))
      const user = userEvent.setup()
      const { router } = await renderApp(`/documents/${FIRST_ID}`)

      await user.click(documentLink('two.png'))
      await screen.findByRole('img', { name: 'two.png' })
      router.history.back()

      expect(
        await screen.findByRole('img', { name: 'one.png' }),
      ).toBeInTheDocument()
    })

    it('says why a document cannot be opened', async () => {
      vi.mocked(getDocument).mockRejectedValue(
        new Error('That image does not exist.'),
      )
      await renderApp(`/documents/${FIRST_ID}`)

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'That image does not exist.',
      )
    })
  })

  describe('tools panel', () => {
    it('floats over an open document', async () => {
      await renderApp(`/documents/${FIRST_ID}`)

      expect(
        await screen.findByRole('dialog', { name: 'Tools' }),
      ).toBeInTheDocument()
    })

    it('is not shown while the document has not loaded', async () => {
      vi.mocked(getDocument).mockRejectedValue(new Error('Gone.'))
      await renderApp(`/documents/${FIRST_ID}`)
      await screen.findByRole('alert')

      expect(
        screen.queryByRole('dialog', { name: 'Tools' }),
      ).not.toBeInTheDocument()
    })

    it('is not shown on the home page, which floats no panel', async () => {
      await renderApp()

      expect(
        await screen.findByRole('menubar', { name: 'Application' }),
      ).toBeVisible()
      expect(
        screen.queryByRole('dialog', { name: 'Tools' }),
      ).not.toBeInTheDocument()
      expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull()
    })

    it('leaves the menu available while a document has not loaded', async () => {
      vi.mocked(getDocument).mockRejectedValue(new Error('Gone.'))
      await renderApp(`/documents/${FIRST_ID}`)
      await screen.findByRole('alert')

      expect(
        within(screen.getByRole('banner')).getByRole('menubar', {
          name: 'Application',
        }),
      ).toBeVisible()
    })
  })
})
