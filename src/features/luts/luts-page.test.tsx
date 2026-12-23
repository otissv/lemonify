import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listDocuments } from '@/features/documents/documents-client'
import {
  deleteLuts,
  getLutUsage,
  listLuts,
  listStandardCategories,
  listStandardLutPage,
} from '@/features/luts/lut-functions'
import { LUT_TILE_SIZE } from '@/features/luts/lut-tile'
import {
  LutTileReplyType,
  LutTileRequestType,
} from '@/features/luts/lut-tile-protocol'
import type { LutTileRequest } from '@/features/luts/lut-tile-protocol'
import { startLutTileWorker } from '@/features/luts/lut-tile-worker-start'
import type { LutTileWorkerLike } from '@/features/luts/lut-tile-client'
import { uploadLut } from '@/features/luts/upload-lut'
import { listSources } from '@/features/sources/source-functions'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { resetStores } from '@/store/reset-stores'
import { documentPage } from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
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
vi.mock('@/features/sources/search-functions', () => ({
  searchLibrary: vi.fn(),
  similarImages: vi.fn(),
  searchWaiting: vi.fn(async () => 0),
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
vi.mock('@/features/luts/lut-functions', () => ({
  listLuts: vi.fn(),
  listStandardCategories: vi.fn(),
  listStandardLutPage: vi.fn(),
  deleteLuts: vi.fn(),
  getLutUsage: vi.fn(),
}))
vi.mock('@/features/luts/upload-lut', () => ({ uploadLut: vi.fn() }))
vi.mock('@/features/luts/lut-tile-worker-start', () => ({
  startLutTileWorker: vi.fn(),
}))

/** A worker that reads every sample and draws every LUT at once. */
class FakeTileWorker implements LutTileWorkerLike {
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null
  onerror: ((event: ErrorEvent) => void) | null = null
  readonly sent: LutTileRequest[] = []

  postMessage(message: LutTileRequest): void {
    this.sent.push(message)
    if (message.type === LutTileRequestType.Cancel) return
    const reply =
      message.type === LutTileRequestType.Sample
        ? { type: LutTileReplyType.Sampled, id: message.id }
        : {
            type: LutTileReplyType.Rendered,
            id: message.id,
            pixels: new ArrayBuffer(4),
          }
    queueMicrotask(() =>
      this.onmessage?.(new MessageEvent('message', { data: reply })),
    )
  }

  terminate(): void {}
}

let tileWorker = new FakeTileWorker()
const put = vi.fn()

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
  vi.mocked(listDocuments).mockResolvedValue(documentPage())
  vi.mocked(listWorkflows).mockResolvedValue(workflowPage())
  vi.mocked(listSources).mockResolvedValue([])
  vi.mocked(listLuts).mockResolvedValue([FILM, CURVE])
  vi.mocked(listStandardCategories).mockResolvedValue(CATEGORIES)
  vi.mocked(listStandardLutPage).mockResolvedValue({ luts: [FRY], next: null })
  vi.stubGlobal('IntersectionObserver', FakeObserver)
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        readonly data: Uint8ClampedArray,
        readonly width: number,
        readonly height: number,
      ) {}
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((
    kind: string,
  ) =>
    kind === '2d'
      ? { putImageData: put }
      : null) as typeof HTMLCanvasElement.prototype.getContext)
  put.mockReset()
  tileWorker = new FakeTileWorker()
  vi.mocked(startLutTileWorker).mockReturnValue(tileWorker)
  observers.clear()
  vi.mocked(getLutUsage).mockResolvedValue([])
})

async function openLuts(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup()
  await renderApp('/luts')
  await screen.findByRole('list', { name: 'LUTs' })
  return user
}

function details(): HTMLElement {
  return screen.getByRole('region', { name: 'LUT properties' })
}

describe('the LUTs page (LUT decision 6)', () => {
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

  it('pictures each LUT on the sample, drawn as it scrolls into view', async () => {
    await openLuts()
    expect(tileWorker.sent.map(({ type }) => type)).toEqual([
      LutTileRequestType.Sample,
    ])

    scrollToEnd()

    await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
    const renders = tileWorker.sent.filter(
      ({ type }) => type === LutTileRequestType.Render,
    )
    expect(renders.map((each) => 'path' in each && each.path)).toEqual([
      '/api/luts/film',
      '/api/luts/curve',
    ])
    const [image] = put.mock.calls[0] ?? []
    expect(image).toMatchObject({ width: LUT_TILE_SIZE, height: LUT_TILE_SIZE })
    expect(
      screen
        .getByRole('button', { name: 'Select Film' })
        .querySelector('canvas')
        ?.closest('[aria-hidden="true"]'),
    ).not.toBeNull()
  })

  it('pictures the LUTs on another picture when one is chosen', async () => {
    vi.mocked(listSources).mockResolvedValue([
      {
        id: 'beach',
        fileName: 'beach.jpg',
        mediaType: 'image/jpeg',
        bytes: 10,
        width: 4,
        height: 3,
      },
    ])
    const user = await openLuts()
    scrollToEnd()
    await waitFor(() => expect(put).toHaveBeenCalledTimes(2))

    await user.click(
      screen.getByRole('button', { name: 'Preview picture: Sample picture' }),
    )
    await user.click(
      await screen.findByRole('button', { name: 'Choose beach.jpg' }),
    )
    scrollToEnd()

    await waitFor(() =>
      expect(tileWorker.sent).toContainEqual({
        type: LutTileRequestType.Sample,
        id: expect.any(Number),
        url: '/api/sources/beach',
      }),
    )
    await waitFor(() => expect(put).toHaveBeenCalledTimes(4))
  })

  it('says when the browser cannot draw the pictures', async () => {
    vi.mocked(startLutTileWorker).mockReturnValue(undefined)
    await openLuts()

    expect(
      await screen.findByText('This browser cannot draw the LUT pictures.'),
    ).toBeVisible()
  })

  it('puts importing and the preview picture in the bar at the bottom of the sidebar, with no heading', async () => {
    await openLuts()

    const bar = within(details()).getByRole('toolbar', { name: 'LUT actions' })
    expect(
      within(bar).getByRole('button', { name: 'Import LUTs…' }),
    ).toBeVisible()
    expect(
      within(bar).getByRole('button', {
        name: 'Preview picture: Sample picture',
      }),
    ).toBeVisible()
    for (const button of within(bar).getAllByRole('button')) {
      expect(button).toHaveTextContent('')
      expect(button).toHaveAttribute('title', button.getAttribute('aria-label'))
    }
    expect(bar.parentElement?.lastElementChild).toBe(bar)
    expect(bar).toHaveClass('border-t')
    expect(screen.queryByRole('toolbar', { name: 'LUTs' })).toBeNull()
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  })

  it('shows the LUT properties in the sidebar, in place of the editor and workflow tabs', async () => {
    await openLuts()

    expect(
      within(details()).getByRole('heading', { name: 'Film' }),
    ).toBeVisible()
    expect(details().closest('[data-slot="sidebar-inner"]')).not.toBeNull()
    expect(screen.queryByRole('tab', { name: 'Editor' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Workflow' })).toBeNull()
    const menu = screen.getByRole('banner')
    expect(
      within(menu).getByRole('menubar', { name: 'Application' }),
    ).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull()
    expect(within(menu).queryByRole('heading', { name: 'Film' })).toBeNull()
  })

  it('selects the first LUT on opening, and always keeps one selected', async () => {
    const user = await openLuts()

    const film = screen.getByRole('button', { name: 'Select Film' })
    expect(film).toHaveAttribute('aria-pressed', 'true')
    expect(
      within(details()).queryByRole('button', { name: 'Clear selection' }),
    ).toBeNull()

    await user.click(screen.getByRole('checkbox', { name: 'Select Film' }))
    expect(film).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Select Curve' }))
    await user.keyboard('{Escape}')
    expect(
      screen.getByRole('button', { name: 'Select Curve' }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(
      within(details()).getByRole('heading', { name: 'Curve' }),
    ).toBeVisible()
  })

  it('shows the documents in the sidebar again on leaving for a document', async () => {
    vi.mocked(listDocuments).mockResolvedValue(documentPage())
    const { router } = await renderApp('/luts')
    await screen.findByRole('list', { name: 'LUTs' })

    await act(() => router.navigate({ to: '/library' }))

    expect(screen.queryByRole('region', { name: 'LUT properties' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Editor' })).toBeNull()
  })

  it('is a page of its own at /luts, apart from the library', async () => {
    await openLuts()

    expect(screen.queryByRole('heading', { name: 'Library' })).toBeNull()
    expect(within(screen.getByRole('main')).queryByRole('tab')).toBeNull()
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
    await renderApp('/luts')

    expect(await screen.findByText('You have no LUTs yet.')).toBeVisible()
  })
})

async function choose(
  user: ReturnType<typeof userEvent.setup>,
  collection: string,
): Promise<void> {
  await user.click(
    within(collections()).getByRole('button', { name: collection }),
  )
}

function collections(): HTMLElement {
  return screen.getByRole('navigation', { name: 'LUT collections' })
}

describe('the standard LUTs on the LUTs page', () => {
  it('are shown by category, leaving the credit to Help > Credits', async () => {
    const user = await openLuts()

    await choose(user, 'Colour moods')

    expect(screen.getByRole('button', { name: 'Select Fry' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Select Film' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Q-DDL' })).toBeNull()
  })

  it('are listed in a sidebar beside the grid, collections opening onto their subcategories', async () => {
    const user = await openLuts()

    const nav = collections()
    expect(
      nav.compareDocumentPosition(screen.getByRole('list', { name: 'LUTs' })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(screen.queryByRole('combobox', { name: 'Collection' })).toBeNull()
    expect(screen.queryByRole('combobox', { name: 'Subcategory' })).toBeNull()
    expect(
      within(nav).getByRole('button', { name: 'My LUTs' }),
    ).toHaveAttribute('aria-current', 'true')
    const moods = within(nav).getByRole('button', { name: 'Colour moods' })
    expect(moods).toHaveAttribute('aria-expanded', 'false')
    expect(within(nav).queryByRole('button', { name: 'Cool' })).toBeNull()

    await user.click(moods)

    expect(moods).toHaveAttribute('aria-expanded', 'true')
    expect(within(nav).getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-current',
      'true',
    )
    expect(within(nav).getByRole('button', { name: 'Cool' })).toBeVisible()
    expect(
      within(nav).getByRole('button', { name: 'My LUTs' }),
    ).not.toHaveAttribute('aria-current')
  })

  it('are narrowed to a subcategory', async () => {
    const user = await openLuts()
    await choose(user, 'Colour moods')

    await user.click(
      within(collections()).getByRole('button', { name: 'Cool' }),
    )
    expect(
      within(collections()).getByRole('button', { name: 'Cool' }),
    ).toHaveAttribute('aria-current', 'true')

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
