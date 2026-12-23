import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SourceSummary } from '@/features/documents/document'
import { listDocuments } from '@/features/documents/documents-client'
import {
  getSourceUsage,
  listSources,
} from '@/features/sources/source-functions'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { useLibraryStore } from '@/store/library-store'
import { resetStores } from '@/store/reset-stores'
import { filterByQuery } from '@/features/app/sidebar-search'
import {
  searchLibrary,
  searchWaiting,
  similarImages,
} from '@/features/sources/search-functions'
import { MatchedBy } from '@/features/sources/search-match'
import type { LibrarySearchResults } from '@/features/sources/search-match'
import { useUiStore } from '@/store/ui-store'
import { documentPage } from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { LibrarySort } from '@/features/library/library-view'
import { workflowPage } from '@/test/workflow-fixtures'

vi.mock('@/features/auth/auth-client', () => ({ signOut: vi.fn() }))
vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  createDocument: vi.fn(),
  updateDocument: vi.fn(),
  deleteDocument: vi.fn(),
}))
vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
  deleteSource: vi.fn(),
  deleteSources: vi.fn(),
  getSourceUsage: vi.fn(),
}))
vi.mock('@/features/sources/caption-functions', () => ({
  imageCaption: vi.fn(async ({ data }: { data: { id: string } }) => ({
    sourceId: data.id,
    state: 'waiting',
    text: null,
    writtenBy: null,
  })),
  writeImageCaption: vi.fn(),
}))
vi.mock('@/features/sources/text-functions', () => ({
  imageText: vi.fn(async ({ data }: { data: { id: string } }) => ({
    sourceId: data.id,
    state: 'waiting',
    text: null,
  })),
  textScript: vi.fn(),
  setTextScript: vi.fn(),
}))
vi.mock('@/features/sources/search-functions', () => ({
  searchLibrary: vi.fn(),
  similarImages: vi.fn(),
  searchWaiting: vi.fn(),
}))
vi.mock('@/features/workflows/workflows-client', () => ({
  listWorkflows: vi.fn(),
  getWorkflow: vi.fn(),
  changeWorkflow: vi.fn(),
  runWorkflow: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))

function source(id: string, fileName: string, bytes = 2048): SourceSummary {
  return {
    id,
    fileName,
    mediaType: 'image/png',
    bytes,
    width: 640,
    height: 480,
  }
}

const CAT = source('cat', 'cat.png', 3 * 1024 * 1024)
const DOG = source('dog', 'dog.jpg', 1024)
const OWL = source('owl', 'owl.png', 5 * 1024)

function grid(): HTMLElement {
  return screen.getByRole('list', { name: 'Images' })
}

function shownNames(): string[] {
  const names: string[] = []
  for (const item of within(grid()).getAllByRole('listitem')) {
    names.push(item.querySelector('span')?.textContent ?? '')
  }
  return names
}

/** Adds an image to the selection or takes it out, as Ctrl-click does. */
async function toggle(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
): Promise<void> {
  await user.keyboard('{Control>}')
  await user.click(screen.getByRole('button', { name }))
  await user.keyboard('{/Control}')
}

function details(): HTMLElement {
  return screen.getByRole('region', { name: 'Image properties' })
}

async function openLibrary(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup()
  await renderApp('/library')
  await screen.findByRole('button', { name: 'Select cat.png' })
  return user
}

/** The server's search as far as file names go, over the library the server lists, with no meaning matches. */
function nameSearch() {
  return async ({ data }: { data: { q: string } }) => ({
    matches: filterByQuery(await listSources(), data.q, ({ fileName }) => [
      fileName,
    ]).map((found) => ({ source: found, by: MatchedBy.Name, score: null })),
    waiting: 0,
    notice: null,
  })
}

beforeEach(() => {
  resetStores()
  vi.mocked(searchWaiting).mockResolvedValue(0)
  vi.mocked(searchLibrary).mockImplementation(nameSearch())
  vi.mocked(similarImages).mockResolvedValue({
    matches: [],
    waiting: 0,
    notice: null,
  })
  vi.mocked(listDocuments).mockResolvedValue(documentPage())
  vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
  vi.mocked(listSources).mockResolvedValue([CAT, DOG, OWL])
  vi.mocked(getSourceUsage).mockResolvedValue([])
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('the library page', () => {
  it('shows the images newest first, with the first one selected and its properties in the sidebar', async () => {
    await openLibrary()

    expect(
      screen.getByRole('heading', { name: 'Library', level: 1 }),
    ).toHaveClass('sr-only')
    expect(within(screen.getByRole('main')).queryByRole('tab')).toBeNull()
    expect(screen.queryByRole('list', { name: 'LUTs' })).toBeNull()
    expect(shownNames()).toEqual(['cat.png', 'dog.jpg', 'owl.png'])
    expect(details().closest('[data-slot="sidebar-inner"]')).not.toBeNull()
    expect(
      await within(details()).findByRole('heading', { name: 'cat.png' }),
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Select cat.png' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.queryByRole('dialog', { name: 'Details' })).toBeNull()
    expect(
      within(details()).queryByRole('button', { name: 'Clear selection' }),
    ).toBeNull()
  })

  it('puts the actions in a bar at the bottom of the sidebar, as icons named by their titles', async () => {
    await openLibrary()

    const bar = await within(details()).findByRole('toolbar', {
      name: 'Image actions',
    })
    const names: string[] = []
    for (const button of within(bar).getAllByRole('button')) {
      expect(button).toHaveTextContent('')
      expect(button).toHaveAttribute('title', button.getAttribute('aria-label'))
      names.push(button.getAttribute('aria-label') ?? '')
    }
    expect(names).toEqual([
      'Write a caption',
      'Open as new document',
      'Add to workflow…',
      'Run workflow on these…',
      'More like this',
      'Delete',
    ])
    expect(bar.parentElement?.lastElementChild).toBe(bar)
  })

  it('says when the library is empty', async () => {
    vi.mocked(listSources).mockResolvedValue([])
    await renderApp('/library')
    expect(await screen.findByText('Your library is empty.')).toBeVisible()
  })

  it('says why the library could not be read', async () => {
    vi.mocked(listSources).mockRejectedValue(new Error('Offline.'))
    await renderApp('/library')
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline.')
  })

  it('searches by file name and sorts by date, name or size', async () => {
    const user = await openLibrary()

    await user.type(
      screen.getByRole('searchbox', { name: 'Search the library' }),
      'png',
    )
    expect(shownNames()).toEqual(['cat.png', 'owl.png'])
    await user.clear(
      screen.getByRole('searchbox', { name: 'Search the library' }),
    )

    const sort = screen.getByRole('combobox', { name: 'Sort by' })
    expect(screen.queryByText('Sort by')).toBeNull()
    await user.selectOptions(sort, 'Largest first')
    expect(shownNames()).toEqual(['cat.png', 'owl.png', 'dog.jpg'])
    await user.selectOptions(sort, 'Name')
    expect(shownNames()).toEqual(['cat.png', 'dog.jpg', 'owl.png'])
    await user.selectOptions(sort, 'Oldest first')
    expect(shownNames()).toEqual(['owl.png', 'dog.jpg', 'cat.png'])
  })

  it('keeps the search in the page address, so it is there again after a reload (UI persistence decision 2)', async () => {
    const user = userEvent.setup()
    const { router } = await renderApp('/library')
    await screen.findByRole('button', { name: 'Select cat.png' })

    await user.type(
      screen.getByRole('searchbox', { name: 'Search the library' }),
      'png',
    )
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'png' })
    })
    await user.clear(
      screen.getByRole('searchbox', { name: 'Search the library' }),
    )
    await waitFor(() => {
      expect(router.state.location.search).toEqual({})
    })
  })

  it('keeps every letter typed quickly, before the address has caught up', async () => {
    const { router } = await renderApp('/library')
    const box = await screen.findByRole('searchbox', {
      name: 'Search the library',
    })

    for (const text of ['o', 'ow', 'owl']) {
      fireEvent.change(box, { target: { value: text } })
    }

    expect(box).toHaveValue('owl')
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'owl' })
    })
    expect(box).toHaveValue('owl')
    expect(shownNames()).toEqual(['owl.png'])
  })

  it('follows the address when it changes, as on back and forward', async () => {
    const { router } = await renderApp('/library?q=owl')
    await screen.findByRole('button', { name: 'Select owl.png' })

    await act(async () => {
      await router.navigate({ to: '/library', search: { q: 'dog' } })
    })

    expect(
      screen.getByRole('searchbox', { name: 'Search the library' }),
    ).toHaveValue('dog')
    expect(shownNames()).toEqual(['dog.jpg'])
  })

  it('shows the search given in the page address', async () => {
    await renderApp('/library?q=owl')
    await screen.findByRole('button', { name: 'Select owl.png' })

    expect(
      screen.getByRole('searchbox', { name: 'Search the library' }),
    ).toHaveValue('owl')
    expect(shownNames()).toEqual(['owl.png'])
  })

  it('ignores a search in the address that is not text', async () => {
    await renderApp('/library?q=%7B%22a%22%3A1%7D')
    await screen.findByRole('button', { name: 'Select cat.png' })

    expect(shownNames()).toHaveLength(3)
  })

  it('does not keep the selection in the address (UI persistence decision 3)', async () => {
    const user = userEvent.setup()
    const { router } = await renderApp('/library')
    await user.click(
      await screen.findByRole('button', { name: 'Select cat.png' }),
    )

    expect(router.state.location.search).toEqual({})
  })

  it('remembers the sort chosen (UI persistence decision 1)', async () => {
    useUiStore.getState().setLibrarySort(LibrarySort.Largest)
    const user = await openLibrary()
    expect(shownNames()).toEqual(['cat.png', 'owl.png', 'dog.jpg'])

    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Sort by' }),
      'Name',
    )
    expect(useUiStore.getState().librarySort).toBe(LibrarySort.Name)
  })

  it('says when no image matches the search', async () => {
    const user = await openLibrary()
    await user.type(
      screen.getByRole('searchbox', { name: 'Search the library' }),
      'zebra',
    )
    expect(await screen.findByText('No images match “zebra”.')).toHaveAttribute(
      'role',
      'status',
    )
  })
})

describe('search by meaning (AI tools decisions 80 to 83)', () => {
  it('says it is searching, not that nothing matches, until the server answers', async () => {
    let answer: (results: LibrarySearchResults) => void = () => undefined
    vi.mocked(searchLibrary).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      }),
    )
    const user = await openLibrary()
    await user.type(
      screen.getByRole('searchbox', { name: 'Search the library' }),
      'zebra',
    )
    expect(await screen.findByText('Searching…')).toHaveAttribute(
      'role',
      'status',
    )
    expect(screen.queryByText('No images match “zebra”.')).toBeNull()

    act(() => {
      answer({ matches: [], waiting: 0, notice: null })
    })
    expect(await screen.findByText('No images match “zebra”.')).toBeVisible()
    expect(screen.queryByText('Searching…')).toBeNull()
  })

  it('shows the name matches first, then the images the server found by meaning', async () => {
    vi.mocked(searchLibrary).mockResolvedValue({
      matches: [
        { source: OWL, by: MatchedBy.Name, score: null },
        { source: DOG, by: MatchedBy.Meaning, score: 0.2 },
        { source: CAT, by: MatchedBy.Meaning, score: 0.18 },
      ],
      waiting: 0,
      notice: null,
    })
    const user = await openLibrary()
    await user.type(
      screen.getByRole('searchbox', { name: 'Search the library' }),
      'owl',
    )

    await waitFor(() => {
      expect(shownNames()).toEqual(['owl.png', 'dog.jpg', 'cat.png'])
    })
    expect(vi.mocked(searchLibrary)).toHaveBeenLastCalledWith({
      data: { q: 'owl' },
    })
  })

  it('says how many images are still being prepared, and why meaning matches are missing', async () => {
    vi.mocked(searchWaiting).mockResolvedValue(2)
    vi.mocked(searchLibrary).mockResolvedValue({
      matches: [],
      waiting: 1,
      notice: 'Search by meaning is not ready yet. Try again in a moment.',
    })
    const user = await openLibrary()
    expect(
      await screen.findByText(
        '2 images are still being prepared for search by meaning.',
      ),
    ).toHaveAttribute('role', 'status')

    await user.type(
      screen.getByRole('searchbox', { name: 'Search the library' }),
      'zebra',
    )
    expect(
      await screen.findByText(
        '1 image is still being prepared for search by meaning.',
      ),
    ).toBeVisible()
    expect(
      screen.getByText(
        'Search by meaning is not ready yet. Try again in a moment.',
      ),
    ).toBeVisible()
  })

  it('reads the waiting count again when pictures were worked out', async () => {
    vi.mocked(searchWaiting).mockResolvedValueOnce(3).mockResolvedValue(0)
    await openLibrary()
    await screen.findByText(
      '3 images are still being prepared for search by meaning.',
    )

    act(() => {
      useLibraryStore.getState().noteSearchChanged()
    })

    await waitFor(() => {
      expect(
        screen.queryByText(/still being prepared for search by meaning/),
      ).toBeNull()
    })
  })

  it('shows the images most like the one selected, kept in the address, and goes back to every image', async () => {
    vi.mocked(similarImages).mockResolvedValue({
      matches: [
        { source: OWL, by: MatchedBy.Meaning, score: 0.9 },
        { source: DOG, by: MatchedBy.Meaning, score: 0.4 },
      ],
      waiting: 0,
      notice: null,
    })
    const user = userEvent.setup()
    const { router } = await renderApp('/library')
    await user.click(
      await screen.findByRole('button', { name: 'Select cat.png' }),
    )

    await user.click(
      within(details()).getByRole('button', { name: 'More like this' }),
    )

    expect(
      await screen.findByRole('heading', { name: 'Images like cat.png' }),
    ).toBeVisible()
    await waitFor(() => {
      expect(shownNames()).toEqual(['owl.png', 'dog.jpg'])
    })
    expect(router.state.location.search).toEqual({ similar: 'cat' })
    expect(vi.mocked(similarImages)).toHaveBeenCalledWith({
      data: { id: 'cat' },
    })

    await user.click(screen.getByRole('button', { name: 'Show all images' }))
    await waitFor(() => {
      expect(shownNames()).toHaveLength(3)
    })
    expect(router.state.location.search).toEqual({})
  })

  it('offers More like this for one image only', async () => {
    const user = await openLibrary()
    await user.click(screen.getByRole('button', { name: 'Select cat.png' }))
    expect(
      within(details()).getByRole('button', { name: 'More like this' }),
    ).toBeVisible()

    await toggle(user, 'Select dog.jpg')
    expect(
      within(details()).queryByRole('button', { name: 'More like this' }),
    ).toBeNull()
  })

  it('says why the images like one could not be shown', async () => {
    vi.mocked(similarImages).mockRejectedValue(
      new Error(
        'This image is still being prepared for search. Try again in a moment.',
      ),
    )
    await renderApp('/library?similar=cat')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This image is still being prepared for search. Try again in a moment.',
    )
  })
})

describe('selecting images', () => {
  it('shows one image’s details: name, size, type and file size', async () => {
    const user = await openLibrary()

    await user.click(screen.getByRole('button', { name: 'Select cat.png' }))

    expect(
      screen.getByRole('button', { name: 'Select cat.png' }),
    ).toHaveAttribute('aria-pressed', 'true')
    const panel = details()
    expect(
      within(panel).getByRole('heading', { name: 'cat.png' }),
    ).toBeVisible()
    expect(panel).toHaveTextContent('640 × 480 px')
    expect(panel).toHaveTextContent('image/png')
    expect(panel).toHaveTextContent('3 MB')
  })

  it('adds and takes out images with Ctrl or Cmd, and selects a run with Shift', async () => {
    const user = await openLibrary()

    await user.click(screen.getByRole('button', { name: 'Select cat.png' }))
    await user.keyboard('{Control>}')
    await user.click(screen.getByRole('button', { name: 'Select owl.png' }))
    await user.keyboard('{/Control}')
    expect(
      within(details()).getByRole('heading', { name: '2 images selected' }),
    ).toBeVisible()
    expect(details()).toHaveTextContent('3 MB')

    await user.click(screen.getByRole('button', { name: 'Select dog.jpg' }))
    await user.keyboard('{Shift>}')
    await user.click(screen.getByRole('button', { name: 'Select owl.png' }))
    await user.keyboard('{/Shift}')
    expect(
      within(details()).getByRole('heading', { name: '2 images selected' }),
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Select dog.jpg' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      screen.getByRole('button', { name: 'Select owl.png' }),
    ).toHaveAttribute('aria-pressed', 'true')

    await toggle(user, 'Select cat.png')
    expect(
      within(details()).getByRole('heading', { name: '3 images selected' }),
    ).toBeVisible()
    await toggle(user, 'Select dog.jpg')
    expect(
      screen.getByRole('button', { name: 'Select dog.jpg' }),
    ).toHaveAttribute('aria-pressed', 'false')
    expect(
      within(details()).getByRole('heading', { name: '2 images selected' }),
    ).toBeVisible()
  })

  it('keeps selected only the images a search still shows', async () => {
    const user = await openLibrary()
    await user.click(screen.getByRole('button', { name: 'Select cat.png' }))
    await toggle(user, 'Select dog.jpg')

    await user.type(
      screen.getByRole('searchbox', { name: 'Search the library' }),
      'cat',
    )

    expect(
      within(details()).getByRole('heading', { name: 'cat.png' }),
    ).toBeVisible()
    await user.clear(
      screen.getByRole('searchbox', { name: 'Search the library' }),
    )
    expect(
      screen.getByRole('button', { name: 'Select dog.jpg' }),
    ).toHaveAttribute('aria-pressed', 'false')
  })

  it('selects with the keyboard: Ctrl+A for every image shown, Shift for a run, Ctrl to add one, Escape for the last one chosen', async () => {
    const user = await openLibrary()
    await user.type(
      screen.getByRole('searchbox', { name: 'Search the library' }),
      'png',
    )

    screen.getByRole('button', { name: 'Select cat.png' }).focus()
    await user.keyboard('{Control>}a{/Control}')
    expect(
      within(details()).getByRole('heading', { name: '2 images selected' }),
    ).toBeVisible()

    await user.keyboard('{Escape}')
    expect(
      within(details()).getByRole('heading', { name: 'cat.png' }),
    ).toBeVisible()

    await user.clear(
      screen.getByRole('searchbox', { name: 'Search the library' }),
    )
    screen.getByRole('button', { name: 'Select cat.png' }).focus()
    await user.keyboard('{Enter}')
    screen.getByRole('button', { name: 'Select owl.png' }).focus()
    await user.keyboard('{Shift>}{Enter}{/Shift}')
    expect(
      within(details()).getByRole('heading', { name: '3 images selected' }),
    ).toBeVisible()

    await user.keyboard('{Control>} {/Control}')
    expect(
      within(details()).getByRole('heading', { name: '2 images selected' }),
    ).toBeVisible()
    expect(
      screen.getByRole('button', { name: 'Select owl.png' }),
    ).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('what uses an image', () => {
  it('lists the documents and workflows that use it, as links, and keeps Delete off with the reason', async () => {
    vi.mocked(getSourceUsage).mockResolvedValue([
      { kind: 'document', id: 'doc-1', name: 'Poster' },
      { kind: 'workflow', id: 'flow-1', name: 'Thumbnails' },
    ])
    const user = await openLibrary()

    await user.click(screen.getByRole('button', { name: 'Select cat.png' }))

    const users = await within(details()).findByRole('list', {
      name: 'Used by',
    })
    const links = within(users).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/documents/doc-1',
      '/workflows/flow-1',
    ])
    expect(links[0]).toHaveTextContent('Poster')
    expect(links[1]).toHaveTextContent('Thumbnails')
    expect(getSourceUsage).toHaveBeenCalledWith({ data: { id: 'cat' } })
    const remove = within(details()).getByRole('button', { name: 'Delete' })
    expect(remove).toBeDisabled()
    expect(remove).toHaveAccessibleDescription(
      'Remove it from the documents and workflows that use it before deleting it.',
    )
    expect(
      within(details()).getByText(
        'Remove it from the documents and workflows that use it before deleting it.',
      ),
    ).not.toBeVisible()
  })

  it('says when nothing uses it', async () => {
    const user = await openLibrary()
    await user.click(screen.getByRole('button', { name: 'Select dog.jpg' }))

    expect(
      await within(details()).findByText('Nothing uses this image.'),
    ).toBeVisible()
    expect(
      within(details()).getByRole('button', { name: 'Delete' }),
    ).toBeEnabled()
  })

  it('says why what uses it could not be found', async () => {
    vi.mocked(getSourceUsage).mockRejectedValue(new Error('Offline.'))
    const user = await openLibrary()
    await user.click(screen.getByRole('button', { name: 'Select dog.jpg' }))

    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'Offline.',
    )
  })
})

describe('changes made elsewhere', () => {
  it('shows images added and deleted in another tab or with the command line, and lets go of a deleted one', async () => {
    const user = await openLibrary()
    await user.click(screen.getByRole('button', { name: 'Select dog.jpg' }))
    const FOX = source('fox', 'fox.png')
    vi.mocked(listSources).mockResolvedValue([FOX, CAT, OWL])

    await act(() => useLibraryStore.getState().refreshSources())

    expect(shownNames()).toEqual(['fox.png', 'cat.png', 'owl.png'])
    expect(
      within(details()).getByRole('heading', { name: 'fox.png' }),
    ).toBeVisible()
  })

  it('reads again what uses the selected image when documents or workflows change', async () => {
    const user = await openLibrary()
    await user.click(screen.getByRole('button', { name: 'Select dog.jpg' }))
    await within(details()).findByText('Nothing uses this image.')
    vi.mocked(getSourceUsage).mockResolvedValue([
      { kind: 'workflow', id: 'flow-1', name: 'Thumbnails' },
    ])

    act(() => {
      useLibraryStore.getState().noteUsageChanged()
    })

    expect(
      await within(details()).findByRole('link', { name: 'Thumbnails' }),
    ).toHaveAttribute('href', '/workflows/flow-1')
    expect(
      within(details()).getByRole('button', { name: 'Delete' }),
    ).toBeDisabled()
  })
})

describe('uploading', () => {
  it('shows how far each upload has got', async () => {
    const upload = vi.fn(
      (
        _file: File,
        onProgress?: (progress: { loaded: number; total: number }) => void,
      ) => {
        onProgress?.({ loaded: 1, total: 4 })
        return new Promise<SourceSummary>(() => undefined)
      },
    )
    useLibraryStore.setState({ upload })
    const user = await openLibrary()

    await user.upload(screen.getByLabelText('Upload images… file'), [
      new File(['abcd'], 'big.png', { type: 'image/png' }),
    ])

    const bar = await screen.findByRole('progressbar', {
      name: 'Uploading big.png',
    })
    expect(bar).toHaveAttribute('aria-valuenow', '25')
    expect(
      within(screen.getByRole('list', { name: 'Uploads' })).getByText(
        /big\.png/,
      ),
    ).toHaveTextContent('big.png: Uploading… 25%')
  })

  it('keeps the uploads when the page is left and opened again', async () => {
    useLibraryStore.setState({
      upload: vi.fn().mockResolvedValue(source('new', 'new.png')),
    })
    const user = userEvent.setup()
    const { router } = await renderApp('/library')
    await screen.findByRole('button', { name: 'Select cat.png' })
    await user.upload(screen.getByLabelText('Upload images… file'), [
      new File(['a'], 'new.png', { type: 'image/png' }),
    ])
    await within(
      await screen.findByRole('list', { name: 'Uploads' }),
    ).findByText('new.png: Uploaded')

    await act(() => router.navigate({ to: '/' }))
    await act(() => router.navigate({ to: '/library' }))

    expect(
      within(await screen.findByRole('list', { name: 'Uploads' })).getByText(
        'new.png: Uploaded',
      ),
    ).toBeVisible()
  })

  it('uploads every image chosen, one after another, saying how each went', async () => {
    const upload = vi
      .fn()
      .mockResolvedValueOnce(source('new', 'new.png'))
      .mockRejectedValueOnce(new Error('That file is not an image.'))
    useLibraryStore.setState({ upload })
    const user = await openLibrary()

    await user.upload(screen.getByLabelText('Upload images… file'), [
      new File(['a'], 'new.png', { type: 'image/png' }),
      new File(['b'], 'broken.png', { type: 'image/png' }),
    ])

    const uploads = await screen.findByRole('list', { name: 'Uploads' })
    await waitFor(() => {
      expect(within(uploads).getByText(/broken\.png/)).toHaveTextContent(
        'broken.png: That file is not an image.',
      )
    })
    expect(within(uploads).getByText(/new\.png/)).toHaveTextContent(
      'new.png: Uploaded',
    )
    expect(upload).toHaveBeenCalledTimes(2)
    expect(
      screen.getByRole('status', { name: 'Upload progress' }),
    ).toHaveTextContent('1 of 2 uploaded, 1 failed')
  })

  it('uploads images dropped on the page, and refuses what is not an image without sending it', async () => {
    const upload = vi.fn().mockResolvedValue(source('new', 'new.png'))
    useLibraryStore.setState({ upload })
    await openLibrary()
    const zone = screen.getByRole('region', { name: 'Library images' })
    const files = [
      new File(['a'], 'new.png', { type: 'image/png' }),
      new File(['b'], 'notes.txt', { type: 'text/plain' }),
    ]

    fireEvent.dragOver(zone, { dataTransfer: { types: ['Files'], files } })
    expect(screen.getByText('Drop images to upload them')).toBeVisible()
    fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files } })

    const uploads = await screen.findByRole('list', { name: 'Uploads' })
    await waitFor(() => {
      expect(within(uploads).getByText(/new\.png/)).toHaveTextContent(
        'new.png: Uploaded',
      )
    })
    expect(within(uploads).getByText(/notes\.txt/)).toHaveTextContent(
      'notes.txt: Only images can be uploaded.',
    )
    expect(upload).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByText('Drop images to upload them'),
    ).not.toBeInTheDocument()
  })

  it('clears the finished uploads from the list', async () => {
    useLibraryStore.setState({
      upload: vi.fn().mockResolvedValue(source('new', 'new.png')),
    })
    const user = await openLibrary()
    await user.upload(screen.getByLabelText('Upload images… file'), [
      new File(['a'], 'new.png', { type: 'image/png' }),
    ])
    await within(
      await screen.findByRole('list', { name: 'Uploads' }),
    ).findByText('new.png: Uploaded')

    await user.click(
      screen.getByRole('button', { name: 'Clear finished uploads' }),
    )

    expect(
      screen.queryByRole('list', { name: 'Uploads' }),
    ).not.toBeInTheDocument()
  })
})
