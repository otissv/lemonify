import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  deleteLuts,
  listLuts,
  listStandardCategories,
  listStandardLuts,
} from '@/features/luts/lut-functions'
import { uploadLut } from '@/features/luts/upload-lut'
import { resetStores } from '@/store/reset-stores'
import { LutsStatus, useLutStore } from '@/store/lut-store'
import { UploadState } from '@/store/upload-store'

vi.mock('@/features/luts/lut-functions', () => ({
  listLuts: vi.fn(),
  listStandardLuts: vi.fn(),
  listStandardCategories: vi.fn(),
  deleteLuts: vi.fn(),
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
  bytes: 100,
  createdAt: '2026-01-01T00:00:00.000Z',
}
const NOIR = { ...FILM, id: 'noir', name: 'Noir' }
const FRY = {
  ...FILM,
  id: 'standard-fry',
  name: 'Fry',
  category: 'color-moods',
  subcategory: 'warm',
  description: 'Warm cast.',
}

beforeEach(() => {
  vi.resetAllMocks()
  resetStores()
  vi.mocked(listStandardLuts).mockResolvedValue([FRY])
})

function cube(name: string): File {
  return new File(['x'], name)
}

describe('useLutStore', () => {
  it('loads the LUTs once, and says when that failed', async () => {
    vi.mocked(listLuts).mockRejectedValueOnce(new Error('offline'))
    await useLutStore.getState().load()
    expect(useLutStore.getState()).toMatchObject({
      status: LutsStatus.Failed,
      error: 'offline',
    })

    vi.mocked(listLuts).mockResolvedValue([FILM])
    await useLutStore.getState().load()
    expect(useLutStore.getState()).toMatchObject({
      status: LutsStatus.Ready,
      luts: [FILM],
      error: null,
    })
  })

  it('reads them again after a change, only once they have been read', async () => {
    await useLutStore.getState().refresh()
    expect(listLuts).not.toHaveBeenCalled()

    vi.mocked(listLuts).mockResolvedValueOnce([FILM])
    await useLutStore.getState().load()
    vi.mocked(listLuts).mockResolvedValueOnce([NOIR, FILM])
    await useLutStore.getState().refresh()

    expect(useLutStore.getState().luts).toEqual([NOIR, FILM])
  })

  it('imports each file, listing a LUT once and keeping why one failed', async () => {
    vi.mocked(uploadLut)
      .mockResolvedValueOnce(FILM)
      .mockRejectedValueOnce(new Error('Line 1 could not be read.'))
      .mockResolvedValueOnce(FILM)

    await useLutStore
      .getState()
      .importFiles([cube('a.cube'), cube('b.cube'), cube('c.cube')])

    expect(useLutStore.getState().luts).toEqual([FILM])
    expect(
      useLutStore.getState().imports.map(({ state, error }) => [state, error]),
    ).toEqual([
      [UploadState.Done, undefined],
      [UploadState.Failed, 'Line 1 could not be read.'],
      [UploadState.Done, undefined],
    ])
    useLutStore.getState().clearFinishedImports()
    expect(useLutStore.getState().imports).toEqual([])
  })

  it('reads the standard LUTs once, however often the library changes', async () => {
    vi.mocked(listLuts).mockResolvedValue([FILM])
    await useLutStore.getState().load()
    expect(listStandardLuts).not.toHaveBeenCalled()
    await useLutStore.getState().loadStandard()
    await useLutStore.getState().loadStandard()
    await useLutStore.getState().refresh()

    expect(useLutStore.getState().standard).toEqual([FRY])
    expect(listStandardLuts).toHaveBeenCalledTimes(1)
  })

  it('reads the standard categories once', async () => {
    const categories = [
      { id: 'color-moods', label: 'Colour moods', subcategories: [] },
    ]
    vi.mocked(listStandardCategories).mockResolvedValue(categories)

    await useLutStore.getState().loadCategories()
    await useLutStore.getState().loadCategories()

    expect(useLutStore.getState().categories).toEqual(categories)
    expect(listStandardCategories).toHaveBeenCalledTimes(1)
  })

  it('keeps a standard LUT out of your own when a file holding one is imported', async () => {
    vi.mocked(uploadLut).mockResolvedValue(FRY)

    await useLutStore.getState().importFiles([cube('fry.cube')])

    expect(useLutStore.getState().luts).toEqual([])
  })

  it('takes deleted LUTs out of the list', async () => {
    vi.mocked(listLuts).mockResolvedValue([FILM, NOIR])
    await useLutStore.getState().load()
    const outcome = {
      deleted: ['film'],
      refused: [
        { id: 'noir', kind: 'conflict' as const, reason: 'It is used.' },
      ],
    }
    vi.mocked(deleteLuts).mockResolvedValue(outcome)

    expect(await useLutStore.getState().removeMany(['film', 'noir'])).toEqual(
      outcome,
    )
    expect(useLutStore.getState().luts).toEqual([NOIR])
  })
})
