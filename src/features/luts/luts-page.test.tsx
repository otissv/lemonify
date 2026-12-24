import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { setLibrary } from '@/test/images-client'
import {
  CURVE,
  FILM,
  FRY,
  ICE,
  deleteLuts,
  getLutUsage,
  listLuts,
  listStandardLuts,
  setLuts,
  setStandardLuts,
} from '@/test/luts-client'
import { listDocuments } from '@/features/documents/documents-client'
import { LutRefusedBecause } from '@/features/luts/deleted-luts'
import { LUT_TILE_SIZE } from '@/features/luts/lut-tile'
import {
  LutTileReplyType,
  LutTileRequestType,
} from '@/features/luts/lut-tile-protocol'
import type { LutTileRequest } from '@/features/luts/lut-tile-protocol'
import { startLutTileWorker } from '@/features/luts/lut-tile-worker-start'
import type { LutTileWorkerLike } from '@/features/luts/lut-tile-client'
import { uploadLut } from '@/features/luts/upload-lut'
import { listWorkflows } from '@/features/workflows/workflows-client'
import { resetStores } from '@/store/reset-stores'
import { documentPage } from '@/test/document-fixtures'
import { renderApp } from '@/test/render-app'
import { workflowPage } from '@/test/workflow-fixtures'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)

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
vi.mock('@/features/luts/luts-client', () => import('@/test/luts-client'))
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
  setLibrary()
  localStorage.clear()
  setLuts(FILM, CURVE)
  setStandardLuts(FRY, ICE)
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
})

async function openLuts(
  address = '/luts',
): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup()
  await renderApp(address)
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
      '/api/v1/luts/film/file',
      '/api/v1/luts/curve/file',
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
    setLibrary({
      id: 'beach',
      fileName: 'beach.jpg',
      mediaType: 'image/jpeg',
      bytes: 10,
      width: 4,
      height: 3,
    })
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
        url: '/api/v1/images/beach/file',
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

  it('says so when an imported LUT is in the library already', async () => {
    vi.mocked(uploadLut).mockResolvedValue({ ...FILM, added: false })
    const user = await openLuts()

    await user.upload(
      screen.getByLabelText('Import LUTs… file'),
      new File(['x'], 'Film.cube'),
    )

    expect(
      await screen.findByText('Film.cube: Already in your library'),
    ).toBeVisible()
    expect(
      screen.getByRole('status', { name: 'Upload progress' }),
    ).toHaveTextContent('0 of 1 uploaded, 1 already in your library')
  })

  it('names the LUT whose recipe uses one', async () => {
    getLutUsage.mockResolvedValue([{ kind: 'lut', id: 'curve', name: 'Curve' }])
    const user = await openLuts()

    await user.click(screen.getByRole('button', { name: 'Select Film' }))

    expect(await within(details()).findByText('Curve (recipe)')).toBeVisible()
  })

  it('shows what uses a LUT and keeps it from being deleted', async () => {
    getLutUsage.mockResolvedValue([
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

  async function confirmDelete(
    user: ReturnType<typeof userEvent.setup>,
  ): Promise<void> {
    await user.click(within(details()).getByRole('button', { name: 'Delete' }))
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      }),
    )
  }

  it('deletes the selected LUTs after asking, and says why one was kept', async () => {
    deleteLuts.mockImplementation(async () => {
      setLuts(CURVE)
      return {
        deleted: 1,
        refused: 1,
        refusals: [
          {
            id: 'curve',
            name: 'Curve',
            because: LutRefusedBecause.InUse,
            reason: 'It is in use.',
          },
        ],
      }
    })
    const user = await openLuts()

    await user.click(screen.getByRole('checkbox', { name: 'Select Curve' }))
    await confirmDelete(user)

    expect(deleteLuts).toHaveBeenCalledWith({ ids: ['film', 'curve'] })
    expect(
      await screen.findByText('Curve was not deleted: It is in use.'),
    ).toBeVisible()
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Select Film' })).toBeNull(),
    )
    expect(
      await screen.findByRole('button', { name: 'Select Curve' }),
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it('says why nothing was deleted, and shows the LUTs again', async () => {
    deleteLuts.mockRejectedValue(new Error('Offline.'))
    setLuts(FILM)
    const user = await openLuts()

    await confirmDelete(user)

    expect(await screen.findByText('Offline.')).toBeVisible()
    expect(
      await screen.findByRole('button', { name: 'Select Film' }),
    ).toBeVisible()
  })

  it('deletes all a search finds, on whichever page, but for one taken out', async () => {
    const many = Array.from({ length: 60 }, (_, index) => ({
      ...FILM,
      id: `film-${index}`,
      name: `Film ${index}`,
    }))
    setLuts(CURVE, ...many)
    const user = await openLuts('/luts?q=film')

    await user.click(screen.getByRole('button', { name: 'Select all 60' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Film 3' }))
    expect(
      within(details()).getByRole('heading', { name: '59 LUTs selected' }),
    ).toBeVisible()
    await confirmDelete(user)

    await waitFor(() =>
      expect(deleteLuts).toHaveBeenCalledWith({
        all: true,
        q: 'film',
        except: ['film-3'],
        count: 59,
      }),
    )
  })

  it('says when there are none', async () => {
    setLuts()
    await renderApp('/luts')

    expect(await screen.findByText('You have no LUTs yet.')).toBeVisible()
  })

  it('says why the LUTs could not be loaded', async () => {
    listLuts.mockRejectedValue(new Error('Offline.'))
    await renderApp('/luts')

    expect(await screen.findByText('Offline.')).toBeVisible()
  })
})

describe('finding LUTs', () => {
  it('searches and sorts them, kept in the address and for the next visit', async () => {
    const user = userEvent.setup()
    const { router } = await renderApp('/luts')
    await screen.findByRole('list', { name: 'LUTs' })

    await user.type(
      screen.getByRole('searchbox', { name: 'Search LUTs' }),
      'curve',
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Select Film' })).toBeNull(),
    )
    expect(router.state.location.search).toMatchObject({ q: 'curve' })

    await user.click(screen.getByRole('combobox', { name: 'Sort LUTs' }))
    await user.click(await screen.findByRole('option', { name: 'Name' }))
    await waitFor(() =>
      expect(listLuts).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: 'curve', sort: 'name' }),
        expect.anything(),
      ),
    )

    await act(() => router.navigate({ to: '/library' }))
    await act(() => router.navigate({ to: '/luts' }))
    expect(router.state.location.search).toMatchObject({
      q: 'curve',
      sort: 'name',
    })
  })

  it('says when none match', async () => {
    await renderApp('/luts?q=nothing')

    expect(await screen.findByText('No LUTs match “nothing”.')).toBeVisible()
    expect(screen.getByRole('searchbox', { name: 'Search LUTs' })).toHaveValue(
      'nothing',
    )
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

    expect(
      await screen.findByRole('button', { name: 'Select Fry' }),
    ).toBeVisible()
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
      expect(screen.queryByRole('button', { name: 'Select Fry' })).toBeNull(),
    )
    expect(screen.getByRole('button', { name: 'Select Ice' })).toBeVisible()
  })

  it('say what they do to colour and where they are filed', async () => {
    const user = await openLuts()
    await choose(user, 'Colour moods')

    await user.click(await screen.findByRole('button', { name: 'Select Fry' }))

    expect(within(details()).getByText('Warm cast.')).toBeVisible()
    expect(within(details()).getByText('Colour moods')).toBeVisible()
    expect(within(details()).getByText('Warm')).toBeVisible()
  })

  it('cannot be deleted', async () => {
    const user = await openLuts()
    await choose(user, 'Colour moods')

    await user.click(await screen.findByRole('button', { name: 'Select Fry' }))

    expect(within(details()).getByText('Standard LUT')).toBeVisible()
    expect(
      within(details()).queryByRole('button', { name: 'Delete' }),
    ).toBeNull()
  })

  it('give way to your own LUTs when one is imported', async () => {
    vi.mocked(uploadLut).mockImplementation(async () => {
      const made = { ...FILM, id: 'new', name: 'New' }
      setLuts(made, FILM)
      return { ...made, added: true }
    })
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

describe('a category of standard LUTs', () => {
  const MANY = Array.from({ length: 50 }, (_, index) => ({
    ...FRY,
    id: `standard-${index}`,
    name: `Mood ${String(index).padStart(2, '0')}`,
  }))

  it('is opened by its address, and read a page at a time, each page once', async () => {
    setStandardLuts(...MANY)
    const user = await openLuts('/luts?collection=color-moods')

    expect(
      within(collections()).getByRole('button', { name: 'All' }),
    ).toHaveAttribute('aria-current', 'true')
    expect(screen.queryByRole('button', { name: 'Select Mood 48' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(
      await screen.findByRole('button', { name: 'Select Mood 48' }),
    ).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Previous' }))
    expect(
      await screen.findByRole('button', { name: 'Select Mood 00' }),
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Select all/ })).toBeNull()
  })

  it('keeps its own search, apart from the person’s own LUTs', async () => {
    const user = await openLuts('/luts?collection=color-moods')
    await user.type(
      screen.getByRole('searchbox', { name: 'Search LUTs' }),
      'ice',
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Select Fry' })).toBeNull(),
    )

    await choose(user, 'My LUTs')
    expect(
      await screen.findByRole('button', { name: 'Select Film' }),
    ).toBeVisible()
    expect(screen.getByRole('searchbox', { name: 'Search LUTs' })).toHaveValue(
      '',
    )
  })

  it('says why it could not be loaded', async () => {
    listStandardLuts.mockRejectedValue(new Error('Offline.'))
    const user = await openLuts()
    await choose(user, 'Colour moods')

    expect(await screen.findByText('Offline.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Select Film' })).toBeNull()
  })
})
