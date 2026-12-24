import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  deleteLutsOptions,
  exportLutOptions,
  importLutOptions,
  keepSameView,
  lutQuery,
  lutsChanged,
  lutsQuery,
} from '@/features/luts/luts-queries'
import { uploadLut } from '@/features/luts/upload-lut'
import { OWN_LUTS } from '@/features/luts/standard-catalogue'
import {
  CURVE,
  FILM,
  FRY,
  deleteLuts,
  exportLut,
  listLuts,
  listStandardLuts,
  lookUpLuts,
  setLuts,
  setStandardLuts,
} from '@/test/luts-client'

vi.mock('@/features/luts/luts-client', () => import('@/test/luts-client'))

vi.mock('@/features/luts/upload-lut', () => ({ uploadLut: vi.fn() }))

const OWN = lutsQuery({ collection: OWN_LUTS })
const MOODS = lutsQuery({ collection: 'color-moods' })

let client: QueryClient

const heldIds = (): string[] | undefined =>
  client.getQueryData(OWN.queryKey)?.items.map(({ id }) => id)

beforeEach(() => {
  vi.resetAllMocks()
  setLuts(FILM, CURVE)
  setStandardLuts(FRY)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

describe('LUTs by id', () => {
  it('asked for at the same moment go in one request, a missing one as null', async () => {
    const found = await Promise.all(
      ['film', 'none', 'standard-fry'].map((id) =>
        client.fetchQuery(lutQuery(id)),
      ),
    )
    expect(found).toEqual([FILM, null, FRY])
    expect(lookUpLuts).toHaveBeenCalledTimes(1)
  })

  it('that a list held are not asked for again', async () => {
    await client.fetchQuery(OWN)
    expect(await client.fetchQuery(lutQuery('film'))).toEqual(FILM)
    expect(lookUpLuts).not.toHaveBeenCalled()
  })
})

describe('the standard LUTs', () => {
  it('are read once, however often the person’s own change', async () => {
    await client.fetchQuery(MOODS)
    await lutsChanged(client)
    await client.fetchQuery(MOODS)
    expect(listStandardLuts).toHaveBeenCalledTimes(1)
  })
})

describe('the page shown while another is read', () => {
  it('is the one before of the same LUTs, and none of others', async () => {
    const page = await client.fetchQuery(OWN)
    const searched = lutsQuery({ collection: OWN_LUTS }, { q: 'film' })
    expect(keepSameView(searched.queryKey)(page, OWN)).toBe(page)
    expect(keepSameView(MOODS.queryKey)(page, OWN)).toBeUndefined()
    const warm = lutsQuery({ collection: 'color-moods', subcategory: 'warm' })
    expect(keepSameView(warm.queryKey)(page, MOODS)).toBeUndefined()
    expect(keepSameView(OWN.queryKey)(undefined, undefined)).toBeUndefined()
  })
})

describe('deleting LUTs', () => {
  function remove(luts: Parameters<typeof deleteLuts>[0]) {
    return client
      .getMutationCache()
      .build(client, deleteLutsOptions(client))
      .execute(luts)
  }

  it('takes those named out of the lists before the server answers', async () => {
    await client.fetchQuery(OWN)
    let answer: () => void = () => undefined
    deleteLuts.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ deleted: 1, refused: 0, refusals: [] })
        }),
    )
    const removing = remove({ ids: ['film'] })
    await vi.waitFor(() => expect(deleteLuts).toHaveBeenCalled())
    expect(heldIds()).toEqual(['curve'])
    expect(client.getQueryData(OWN.queryKey)?.total).toBe(1)
    answer()
    await removing
    expect(client.getQueryState(OWN.queryKey)?.isInvalidated).toBe(true)
  })

  it('has what was taken out come back when it is refused', async () => {
    await client.fetchQuery(OWN)
    deleteLuts.mockRejectedValue(new Error('Offline.'))
    await expect(remove({ ids: ['film'] })).rejects.toThrow('Offline.')
    await client.fetchQuery(OWN)
    expect(heldIds()).toEqual(['film', 'curve'])
    expect(listLuts).toHaveBeenCalledTimes(2)
  })
})

describe('a LUT this tab added', () => {
  it('is known at once, and the lists are read again', async () => {
    await client.fetchQuery(OWN)
    const made = { ...FILM, id: 'made', name: 'Made' }
    vi.mocked(uploadLut).mockResolvedValue({ ...made, added: true })
    const file = new File(['lut'], 'made.cube')
    const onProgress = vi.fn()

    await new MutationObserver(client, importLutOptions(client)).mutate({
      file,
      onProgress,
    })

    expect(uploadLut).toHaveBeenCalledWith(file, onProgress)
    expect(client.getQueryData(lutQuery('made').queryKey)).toEqual(made)
    await vi.waitFor(() =>
      expect(client.getQueryState(OWN.queryKey)?.isInvalidated).toBe(true),
    )
  })

  it('is made of a document once its edits are saved', async () => {
    const order: string[] = []
    exportLut.mockImplementation(async () => {
      order.push('export')
      return { lut: { ...FILM, id: 'made' }, leftOut: [] }
    })
    const settle = async (id: string): Promise<void> => {
      order.push(`settle ${id}`)
    }
    await client
      .getMutationCache()
      .build(client, exportLutOptions(client, 'doc', settle))
      .execute({ grid: 17 })
    expect(order).toEqual(['settle doc', 'export'])
    expect(client.getQueryData(lutQuery('made').queryKey)).toBeDefined()
  })
})
