import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listDocuments } from '@/features/documents/document-functions'
import {
  deleteLuts,
  getLutUsage,
  listLuts,
  listStandardCategories,
  listStandardLutPage,
} from '@/features/luts/lut-functions'
import { uploadLut } from '@/features/luts/upload-lut'
import { listSources } from '@/features/sources/source-functions'
import { listWorkflows } from '@/features/workflows/workflow-functions'
import { resetStores } from '@/store/reset-stores'
import { renderApp } from '@/test/render-app'

vi.mock('@/features/auth/auth-client', () => ({ signOut: vi.fn() }))
vi.mock('@/features/documents/document-functions', () => ({
  listDocuments: vi.fn(),
  createDocument: vi.fn(),
}))
vi.mock('@/features/sources/source-functions', () => ({
  listSources: vi.fn(),
  deleteSource: vi.fn(),
  deleteSources: vi.fn(),
  getSourceUsage: vi.fn(),
}))
vi.mock('@/features/sources/search-functions', () => ({
  searchLibrary: vi.fn(),
  similarImages: vi.fn(),
  searchWaiting: vi.fn(async () => 0),
}))
vi.mock('@/features/workflows/workflow-functions', () => ({
  listWorkflows: vi.fn(),
  getWorkflow: vi.fn(),
  changeWorkflow: vi.fn(),
  runWorkflow: vi.fn(),
}))
vi.mock('@/features/luts/lut-functions', () => ({
  listLuts: vi.fn(),
  listStandardCategories: vi.fn(),
  listStandardLutPage: vi.fn(),
  deleteLuts: vi.fn(),
  getLutUsage: vi.fn(),
}))
vi.mock('@/features/luts/upload-lut', () => ({ uploadLut: vi.fn() }))

const FILM = {
  id: 'film',
  category: null,
  subcategory: null,
  description: null,
  name: 'Film',
  dimension: 3 as const,
  size: 33,
  bytes: 2048,
  createdAt: '2026-01-02T00:00:00.000Z',
}
const FRY = {
  ...FILM,
  id: 'standard-fry',
  name: 'Fry',
  size: 17,
  category: 'color-moods',
  subcategory: 'warm',
  description: 'Warm cast.',
}
const CATEGORIES = [
  {
    id: 'color-moods',
    label: 'Colour moods',
    subcategories: [
      { id: 'warm', label: 'Warm' },
      { id: 'cool', label: 'Cool' },
    ],
  },
]
const CURVE = {
  ...FILM,
  id: 'curve',
  name: 'Curve',
  dimension: 1 as const,
  size: 1024,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const observers = new Set<FakeObserver>()

class FakeObserver {
  readonly #callback: IntersectionObserverCallback
  constructor(callback: IntersectionObserverCallback) {
    this.#callback = callback
  }
  observe(): void {
    observers.add(this)
  }
  disconnect(): void {
    observers.delete(this)
  }
  reach(): void {
    this.#callback(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    )
  }
}

/** The end of the list scrolls into view. */
function scrollToEnd(): void {
  act(() => {
    for (const observer of [...observers]) observer.reach()
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  resetStores()
  vi.mocked(listDocuments).mockResolvedValue([])
  vi.mocked(listWorkflows).mockResolvedValue([])
  vi.mocked(listSources).mockResolvedValue([])
  vi.mocked(listLuts).mockResolvedValue([FILM, CURVE])
  vi.mocked(listStandardCategories).mockResolvedValue(CATEGORIES)
  vi.mocked(listStandardLutPage).mockResolvedValue({ luts: [FRY], next: null })
  vi.stubGlobal('IntersectionObserver', FakeObserver)
  observers.clear()
  vi.mocked(getLutUsage).mockResolvedValue([])
})

async function openLuts(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup()
  await renderApp('/library?tab=luts')
  await screen.findByRole('list', { name: 'LUTs' })
  return user
}

function details(): HTMLElement {
  return screen.getByRole('dialog', { name: 'Details' })
}

describe('the LUTs tab of the library page (LUT decision 6)', () => {
  it('lists the LUTs, and no images, with their kind and grid', async () => {
    await openLuts()

    const items = within(screen.getByRole('list', { name: 'LUTs' }))
    expect(
      items.getByRole('button', { name: 'Select Film' }),
    ).toHaveTextContent('3D · 33')
    expect(
      items.getByRole('button', { name: 'Select Curve' }),
    ).toHaveTextContent('1D · 1024')
    expect(screen.queryByRole('list', { name: 'Images' })).toBeNull()
  })

  it('pictures each LUT, read as it scrolls into view', async () => {
    await openLuts()

    const picture = screen
      .getByRole('button', { name: 'Select Film' })
      .querySelector('img')
    expect(picture).toHaveAttribute('src', '/api/luts/film/preview')
    expect(picture).toHaveAttribute('loading', 'lazy')
    expect(picture).toHaveAttribute('alt', '')
  })

  it('is reached from the Images tab', async () => {
    const user = userEvent.setup()
    await renderApp('/library')

    await user.click(await screen.findByRole('tab', { name: 'LUTs' }))

    expect(await screen.findByRole('list', { name: 'LUTs' })).toBeVisible()
  })

  it('imports chosen files and says why one was refused', async () => {
    vi.mocked(uploadLut).mockRejectedValue(new Error('Line 1 is wrong.'))
    const user = await openLuts()

    await user.upload(
      screen.getByLabelText('Import LUTs… file'),
      new File(['x'], 'bad.cube'),
    )

    expect(await screen.findByText('bad.cube: Line 1 is wrong.')).toBeVisible()
  })

  it('shows what uses a LUT and keeps it from being deleted', async () => {
    vi.mocked(getLutUsage).mockResolvedValue([
      { kind: 'document', id: 'doc', name: 'Poster' },
    ])
    const user = await openLuts()

    await user.click(screen.getByRole('button', { name: 'Select Film' }))

    expect(
      await within(details()).findByRole('link', { name: 'Poster' }),
    ).toBeVisible()
    expect(
      within(details()).getByRole('button', { name: 'Delete' }),
    ).toBeDisabled()
  })

  it('deletes the selected LUTs after asking', async () => {
    vi.mocked(deleteLuts).mockResolvedValue({
      deleted: ['film'],
      refused: [{ id: 'curve', kind: 'conflict', reason: 'Curve is in use.' }],
    })
    const user = await openLuts()

    await user.click(screen.getByRole('checkbox', { name: 'Select Film' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Curve' }))
    await user.click(within(details()).getByRole('button', { name: 'Delete' }))
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      }),
    )

    expect(deleteLuts).toHaveBeenCalledWith({
      data: { ids: ['film', 'curve'] },
    })
    expect(await screen.findByText('Curve is in use.')).toBeVisible()
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Select Film' })).toBeNull(),
    )
  })

  it('says when there are none', async () => {
    vi.mocked(listLuts).mockResolvedValue([])
    await renderApp('/library?tab=luts')

    expect(await screen.findByText('You have no LUTs yet.')).toBeVisible()
  })
})

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  collection: string,
): Promise<void> {
  await user.click(screen.getByRole('combobox', { name: 'Collection' }))
  await user.click(await screen.findByRole('option', { name: collection }))
}

describe('the standard LUTs on the LUTs tab', () => {
  it('are shown by category, leaving the credit to Help > Credits', async () => {
    const user = await openLuts()

    await choose(user, 'Colour moods')

    expect(screen.getByRole('button', { name: 'Select Fry' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Select Film' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Q-DDL' })).toBeNull()
  })

  it('are narrowed to a subcategory', async () => {
    const user = await openLuts()
    expect(screen.queryByRole('combobox', { name: 'Subcategory' })).toBeNull()
    await choose(user, 'Colour moods')

    await user.click(screen.getByRole('combobox', { name: 'Subcategory' }))
    await user.click(await screen.findByRole('option', { name: 'Cool' }))

    await waitFor(() =>
      expect(listStandardLutPage).toHaveBeenLastCalledWith({
        data: { category: 'color-moods', subcategory: 'cool' },
      }),
    )
  })

  it('say what they do to colour and where they are filed', async () => {
    const user = await openLuts()
    await choose(user, 'Colour moods')

    await user.click(screen.getByRole('button', { name: 'Select Fry' }))

    expect(within(details()).getByText('Warm cast.')).toBeVisible()
    expect(within(details()).getByText('Colour moods')).toBeVisible()
    expect(within(details()).getByText('Warm')).toBeVisible()
  })

  it('cannot be deleted', async () => {
    const user = await openLuts()
    await choose(user, 'Colour moods')

    await user.click(screen.getByRole('button', { name: 'Select Fry' }))

    expect(within(details()).getByText('Standard LUT')).toBeVisible()
    expect(
      within(details()).queryByRole('button', { name: 'Delete' }),
    ).toBeNull()
  })

  it('give way to your own LUTs when one is imported', async () => {
    vi.mocked(uploadLut).mockResolvedValue({ ...FILM, id: 'new', name: 'New' })
    const user = await openLuts()
    await choose(user, 'Colour moods')

    await user.upload(
      screen.getByLabelText('Import LUTs… file'),
      new File(['x'], 'new.cube'),
    )

    expect(
      await screen.findByRole('button', { name: 'Select New' }),
    ).toBeVisible()
  })
})

describe('scrolling through a category of standard LUTs', () => {
  const next = { ...FRY, id: 'standard-gomez', name: 'Gomez' }

  async function openMoods(): Promise<void> {
    const user = await openLuts()
    await choose(user, 'Colour moods')
    await screen.findByRole('button', { name: 'Select Fry' })
  }

  it('asks for one page, and the next only at the end of the list', async () => {
    vi.mocked(listStandardLutPage)
      .mockResolvedValueOnce({ luts: [FRY], next: 'Fry' })
      .mockResolvedValueOnce({ luts: [next], next: null })
    await openMoods()

    expect(listStandardLutPage).toHaveBeenCalledTimes(1)
    scrollToEnd()

    expect(
      await screen.findByRole('button', { name: 'Select Gomez' }),
    ).toBeVisible()
    expect(screen.getByRole('button', { name: 'Select Fry' })).toBeVisible()
    expect(listStandardLutPage).toHaveBeenLastCalledWith({
      data: { category: 'color-moods', after: 'Fry' },
    })
    scrollToEnd()
    expect(listStandardLutPage).toHaveBeenCalledTimes(2)
  })

  it('says why a page failed, and reads it again when asked', async () => {
    vi.mocked(listStandardLutPage)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ luts: [FRY], next: null })
    const user = await openLuts()
    await choose(user, 'Colour moods')

    await user.click(await screen.findByRole('button', { name: 'Try again' }))

    expect(
      await screen.findByRole('button', { name: 'Select Fry' }),
    ).toBeVisible()
  })
})
