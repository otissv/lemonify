import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SourceSummary } from '@/features/documents/document'
import { listDocuments } from '@/features/documents/documents-client'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { resetStores } from '@/store/reset-stores'
import { documentPage } from '@/test/document-fixtures'
import {
  byMeaning,
  byName,
  deleteImages,
  getImageUsage,
  getSearchWaiting,
  libraryImage,
  listImages,
  listSimilarImages,
  searchImages,
  setLibrary,
} from '@/test/images-client'
import { renderApp } from '@/test/render-app'
import { uploadSource } from '@/features/documents/upload-source'
import {
  imageSearchChanged,
  imagesChanged,
  usageChanged,
} from '@/features/sources/images-queries'
import type { ImageSearchPage } from '@/features/sources/search-match'
import { workflowPage } from '@/test/workflow-fixtures'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)
vi.mock('@/features/documents/upload-source', () => ({ uploadSource: vi.fn() }))
vi.mock('@/features/auth/auth-client', () => ({ signOut: vi.fn() }))
vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  createDocument: vi.fn(),
  updateDocument: vi.fn(),
  deleteDocument: vi.fn(),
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

const CAT = {
  ...libraryImage('cat', 'cat.png', 3 * 1024 * 1024),
  width: 640,
  height: 480,
}
const DOG = {
  ...libraryImage('dog', 'dog.jpg', 1024),
  width: 640,
  height: 480,
}
const OWL = libraryImage('owl', 'owl.png', 5 * 1024)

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

function searchBox(): HTMLElement {
  return screen.getByRole('searchbox', { name: 'Search images' })
}

/** Types a search and waits for the images it finds. */
async function searchFor(
  user: ReturnType<typeof userEvent.setup>,
  words: string,
  ...found: ReadonlyArray<string>
): Promise<void> {
  await user.clear(searchBox())
  if (words !== '') await user.type(searchBox(), words)
  await waitFor(() => expect(shownNames()).toEqual(found))
}

async function sortBy(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  ...shown: ReadonlyArray<string>
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: 'Sort images' }))
  await user.click(await screen.findByRole('option', { name }))
  await waitFor(() => expect(shownNames()).toEqual(shown))
}

function found(
  items: ImageSearchPage['items'],
  over: Partial<ImageSearchPage> = {},
): ImageSearchPage {
  return {
    items,
    total: items.length,
    next: null,
    previous: null,
    waiting: 0,
    notice: null,
    ...over,
  }
}

beforeEach(() => {
  resetStores()
  localStorage.clear()
  setLibrary(CAT, DOG, OWL)
  vi.mocked(listDocuments).mockResolvedValue(documentPage())
  vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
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
    setLibrary()
    await renderApp('/library')
    expect(await screen.findByText('Your library is empty.')).toBeVisible()
  })

  it('says why the library could not be read', async () => {
    listImages.mockRejectedValue(new Error('Offline.'))
    await renderApp('/library')
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline.')
  })

  it('searches by file name and sorts by date, name or size', async () => {
    const user = await openLibrary()

    await searchFor(user, 'png', 'cat.png', 'owl.png')
    await searchFor(user, '', 'cat.png', 'dog.jpg', 'owl.png')

    await sortBy(user, 'Largest first', 'cat.png', 'owl.png', 'dog.jpg')
    await sortBy(user, 'Name', 'cat.png', 'dog.jpg', 'owl.png')
    await sortBy(user, 'Oldest first', 'owl.png', 'dog.jpg', 'cat.png')
  })

  it('keeps the search, order and page in the address, so they are there again after a reload (decision 20 of the API design)', async () => {
    const user = userEvent.setup()
    const { router } = await renderApp('/library')
    await screen.findByRole('button', { name: 'Select cat.png' })

    await searchFor(user, 'png', 'cat.png', 'owl.png')
    expect(router.state.location.search).toEqual({ q: 'png' })
    await sortBy(user, 'Oldest first', 'owl.png', 'cat.png')
    expect(router.state.location.search).toEqual({ q: 'png', sort: 'oldest' })
    await searchFor(user, '', 'owl.png', 'dog.jpg', 'cat.png')
    expect(router.state.location.search).toEqual({ sort: 'oldest' })
  })

  it('keeps every letter typed quickly, before the address has caught up', async () => {
    const { router } = await renderApp('/library')
    const box = await screen.findByRole('searchbox', { name: 'Search images' })

    for (const text of ['o', 'ow', 'owl']) {
      fireEvent.change(box, { target: { value: text } })
    }

    expect(box).toHaveValue('owl')
    await waitFor(() => {
      expect(router.state.location.search).toEqual({ q: 'owl' })
    })
    expect(box).toHaveValue('owl')
    await waitFor(() => expect(shownNames()).toEqual(['owl.png']))
  })

  it('follows the address when it changes, as on back and forward', async () => {
    const { router } = await renderApp('/library?q=owl')
    await screen.findByRole('button', { name: 'Select owl.png' })

    await act(async () => {
      await router.navigate({ to: '/library', search: { q: 'dog' } })
    })
    await screen.findByRole('button', { name: 'Select dog.jpg' })

    expect(searchBox()).toHaveValue('dog')
    expect(shownNames()).toEqual(['dog.jpg'])
  })

  it('shows the search given in the page address', async () => {
    await renderApp('/library?q=owl')
    await screen.findByRole('button', { name: 'Select owl.png' })

    expect(searchBox()).toHaveValue('owl')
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

  it('opens with the search and order chosen last in this browser', async () => {
    const user = await openLibrary()
    await sortBy(user, 'Largest first', 'cat.png', 'owl.png', 'dog.jpg')
    cleanup()

    const { router } = await renderApp('/library')

    await screen.findByRole('button', { name: 'Select owl.png' })
    expect(router.state.location.search).toEqual({ sort: 'largest' })
    expect(shownNames()).toEqual(['cat.png', 'owl.png', 'dog.jpg'])
  })

  it('says when no image matches the search', async () => {
    const user = await openLibrary()
    await user.type(searchBox(), 'zebra')
    expect(await screen.findByText('No images match “zebra”.')).toHaveAttribute(
      'role',
      'status',
    )
  })
})

describe('search by meaning (AI tools decisions 80 to 83)', () => {
  it('shows what the words find at once, then the images found by meaning too', async () => {
    let answer: (page: ImageSearchPage) => void = () => undefined
    searchImages.mockImplementation(({ meaning }) =>
      meaning
        ? new Promise((resolve) => {
            answer = resolve
          })
        : Promise.resolve(found([byName(OWL)])),
    )
    const user = await openLibrary()
    await searchFor(user, 'owl', 'owl.png')

    act(() => {
      answer(found([byName(OWL), byMeaning(DOG, 0.2), byMeaning(CAT, 0.18)]))
    })

    await waitFor(() => {
      expect(shownNames()).toEqual(['owl.png', 'dog.jpg', 'cat.png'])
    })
    expect(searchImages).toHaveBeenCalledWith(
      { q: 'owl', sort: 'newest', limit: 100, meaning: true },
      expect.anything(),
    )
  })

  it('says it is searching, not that nothing matches, until the whole answer is there', async () => {
    let answer: (page: ImageSearchPage) => void = () => undefined
    searchImages.mockImplementation(({ meaning }) =>
      meaning
        ? new Promise((resolve) => {
            answer = resolve
          })
        : Promise.resolve(found([])),
    )
    const user = await openLibrary()
    await user.type(searchBox(), 'zebra')
    expect(await screen.findByText('Searching…')).toHaveAttribute(
      'role',
      'status',
    )
    expect(screen.queryByText('No images match “zebra”.')).toBeNull()

    act(() => {
      answer(found([]))
    })
    expect(await screen.findByText('No images match “zebra”.')).toBeVisible()
    expect(screen.queryByText('Searching…')).toBeNull()
  })

  it('says how many images are still being prepared, and why meaning matches are missing', async () => {
    getSearchWaiting.mockResolvedValue({ waiting: 2 })
    searchImages.mockResolvedValue(
      found([], {
        notice: 'Search by meaning is not ready yet. Try again in a moment.',
      }),
    )
    const user = await openLibrary()
    expect(
      await screen.findByText(
        '2 images are still being prepared for search by meaning.',
      ),
    ).toHaveAttribute('role', 'status')

    await user.type(searchBox(), 'zebra')
    expect(
      await screen.findByText(
        'Search by meaning is not ready yet. Try again in a moment.',
      ),
    ).toBeVisible()
  })

  it('reads the waiting count again when pictures were worked out', async () => {
    getSearchWaiting
      .mockResolvedValueOnce({ waiting: 3 })
      .mockResolvedValue({ waiting: 0 })
    const { queryClient } = await renderApp('/library')
    await screen.findByText(
      '3 images are still being prepared for search by meaning.',
    )

    await act(() => imageSearchChanged(queryClient))

    await waitFor(() => {
      expect(
        screen.queryByText(/still being prepared for search by meaning/),
      ).toBeNull()
    })
  })

  it('shows the images most like the one selected, kept in the address, and goes back to every image', async () => {
    listSimilarImages.mockResolvedValue({
      items: [byMeaning(OWL, 0.9), byMeaning(DOG, 0.4)],
      waiting: 0,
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
    expect(listSimilarImages).toHaveBeenCalledWith('cat', expect.anything())

    await user.click(screen.getByRole('button', { name: 'Show all images' }))
    await waitFor(() => {
      expect(shownNames()).toHaveLength(3)
    })
    expect(router.state.location.search).not.toHaveProperty('similar')
  })

  it('leaves the images like one for a search of the whole library', async () => {
    listSimilarImages.mockResolvedValue({
      items: [byMeaning(OWL, 0.9)],
      waiting: 0,
    })
    const user = userEvent.setup()
    const { router } = await renderApp('/library?similar=cat')
    await screen.findByRole('button', { name: 'Select owl.png' })

    await searchFor(user, 'dog', 'dog.jpg')

    expect(router.state.location.search).toMatchObject({ q: 'dog' })
    expect(router.state.location.search).not.toHaveProperty('similar')
    expect(
      screen.queryByRole('heading', { name: 'Images like cat.png' }),
    ).toBeNull()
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
    listSimilarImages.mockRejectedValue(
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

describe('more images than a page holds', () => {
  const MANY = Array.from({ length: 250 }, (_, index) =>
    libraryImage(`i${index}`, `photo-${index}.png`),
  )

  beforeEach(() => setLibrary(...MANY))

  async function openMany(path = '/library') {
    const user = userEvent.setup()
    const { router } = await renderApp(path)
    await screen.findByRole('list', { name: 'Images' })
    return { user, router }
  }

  it('shows a page at a time, with the page in the address and how many there are in all', async () => {
    const { user, router } = await openMany()
    expect(await screen.findByText('250 images')).toBeVisible()
    expect(shownNames()).toHaveLength(100)

    await user.click(screen.getByRole('button', { name: 'Next' }))

    await screen.findByRole('button', { name: 'Select photo-100.png' })
    expect(router.state.location.search).toEqual({ after: '100' })
    expect(shownNames()).toHaveLength(100)
  })

  it('selects every image on every page, not only those on screen (decision 21 of the API design)', async () => {
    const { user, router } = await openMany()

    await user.click(
      await screen.findByRole('button', { name: 'Select all 250' }),
    )

    expect(
      await within(details()).findByRole('heading', {
        name: '250 images selected',
      }),
    ).toBeVisible()
    expect(router.state.location.search).toEqual({ select: 'all' })
    await user.click(screen.getByRole('button', { name: 'Select photo-3.png' }))
    await waitFor(() => {
      expect(router.state.location.search).not.toHaveProperty('select')
    })
  })

  it('offers all of a search only once it knows everything the search finds', async () => {
    const [first, second, third] = MANY
    if (!first || !second || !third) throw new Error('There are no images.')
    let answer: (page: ImageSearchPage) => void = () => undefined
    searchImages.mockImplementation(({ meaning }) =>
      meaning
        ? new Promise((resolve) => {
            answer = resolve
          })
        : Promise.resolve(found([byName(first), byName(second)])),
    )
    await openMany('/library?q=photo&select=all')
    await waitFor(() => expect(shownNames()).toHaveLength(2))
    expect(screen.queryByRole('button', { name: /^Select all/ })).toBeNull()
    expect(
      within(details()).getByRole('heading', { name: 'photo-0.png' }),
    ).toBeVisible()

    act(() => {
      answer(found([byName(first), byName(second), byMeaning(third, 0.2)]))
    })

    expect(
      await within(details()).findByRole('heading', {
        name: '3 images selected',
      }),
    ).toBeVisible()
  })

  it('takes one image out of all of them, and deletes the rest by the search and not by their ids', async () => {
    const { user } = await openMany('/library?q=photo-1')
    await user.click(await screen.findByRole('button', { name: /^Select all/ }))
    await toggle(user, 'Select photo-1.png')
    await user.click(within(details()).getByRole('button', { name: 'Delete' }))
    await user.click(
      within(
        await screen.findByRole('alertdialog', { name: 'Delete 110 images?' }),
      ).getByRole('button', { name: 'Delete' }),
    )

    await waitFor(() => {
      expect(deleteImages).toHaveBeenCalledWith({
        all: true,
        q: 'photo-1',
        sort: 'newest',
        except: ['i1'],
        count: 110,
      })
    })
    await waitFor(() => expect(shownNames()).toEqual(['photo-1.png']))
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

    await searchFor(user, 'cat', 'cat.png')

    expect(
      within(details()).getByRole('heading', { name: 'cat.png' }),
    ).toBeVisible()
    await searchFor(user, '', 'cat.png', 'dog.jpg', 'owl.png')
    expect(
      screen.getByRole('button', { name: 'Select dog.jpg' }),
    ).toHaveAttribute('aria-pressed', 'false')
  })

  it('selects with the keyboard: Ctrl+A for every image shown, Shift for a run, Ctrl to add one, Escape for the last one chosen', async () => {
    const user = await openLibrary()
    await searchFor(user, 'png', 'cat.png', 'owl.png')

    screen.getByRole('button', { name: 'Select cat.png' }).focus()
    await user.keyboard('{Control>}a{/Control}')
    expect(
      within(details()).getByRole('heading', { name: '2 images selected' }),
    ).toBeVisible()

    await user.keyboard('{Escape}')
    expect(
      within(details()).getByRole('heading', { name: 'cat.png' }),
    ).toBeVisible()

    await searchFor(user, '', 'cat.png', 'dog.jpg', 'owl.png')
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
    getImageUsage.mockResolvedValue([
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
    expect(getImageUsage).toHaveBeenCalledWith('cat', expect.anything())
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
    getImageUsage.mockRejectedValue(new Error('Offline.'))
    const user = await openLibrary()
    await user.click(screen.getByRole('button', { name: 'Select dog.jpg' }))

    expect(await within(details()).findByRole('alert')).toHaveTextContent(
      'Offline.',
    )
  })
})

describe('changes made elsewhere', () => {
  it('shows images added and deleted in another tab or with the command line, and lets go of a deleted one', async () => {
    const user = userEvent.setup()
    const { queryClient } = await renderApp('/library')
    await user.click(
      await screen.findByRole('button', { name: 'Select dog.jpg' }),
    )
    setLibrary(libraryImage('fox', 'fox.png'), CAT, OWL)

    await act(() => imagesChanged(queryClient))
    await screen.findByRole('button', { name: 'Select fox.png' })

    expect(shownNames()).toEqual(['fox.png', 'cat.png', 'owl.png'])
    expect(
      within(details()).getByRole('heading', { name: 'fox.png' }),
    ).toBeVisible()
  })

  it('reads again what uses the selected image when documents or workflows change', async () => {
    const user = userEvent.setup()
    const { queryClient } = await renderApp('/library')
    await user.click(
      await screen.findByRole('button', { name: 'Select dog.jpg' }),
    )
    await within(details()).findByText('Nothing uses this image.')
    getImageUsage.mockResolvedValue([
      { kind: 'workflow', id: 'flow-1', name: 'Thumbnails' },
    ])

    await act(() => usageChanged(queryClient))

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
    vi.mocked(uploadSource).mockImplementation((_file, onProgress) => {
      onProgress?.({ loaded: 1, total: 4 })
      return new Promise<SourceSummary>(() => undefined)
    })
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
    vi.mocked(uploadSource).mockResolvedValue(libraryImage('new', 'new.png'))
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
    vi.mocked(uploadSource)
      .mockResolvedValueOnce(libraryImage('new', 'new.png'))
      .mockRejectedValueOnce(new Error('That file is not an image.'))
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
    expect(uploadSource).toHaveBeenCalledTimes(2)
    expect(
      screen.getByRole('status', { name: 'Upload progress' }),
    ).toHaveTextContent('1 of 2 uploaded, 1 failed')
  })

  it('uploads images dropped on the page, and refuses what is not an image without sending it', async () => {
    vi.mocked(uploadSource).mockResolvedValue(libraryImage('new', 'new.png'))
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
    expect(uploadSource).toHaveBeenCalledTimes(1)
    expect(
      screen.queryByText('Drop images to upload them'),
    ).not.toBeInTheDocument()
  })

  it('clears the finished uploads from the list', async () => {
    vi.mocked(uploadSource).mockResolvedValue(libraryImage('new', 'new.png'))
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
