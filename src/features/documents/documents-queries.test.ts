import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DocumentSummary } from '@/features/documents/document'
import { listDocuments } from '@/features/documents/documents-client'
import {
  documentListQuery,
  documentLists,
} from '@/features/documents/documents-queries'
import type { Page } from '@/features/lists/list-query'
import { documentRow } from '@/test/document-fixtures'

vi.mock('@/features/documents/documents-client', () => ({
  listDocuments: vi.fn(),
  updateDocument: vi.fn(),
  deleteDocument: vi.fn(),
}))

const [PEAR, FIG, KIWI] = [
  documentRow('1', 'Pear'),
  documentRow('2', 'Fig'),
  documentRow('3', 'Kiwi'),
]

let client: QueryClient

function pageOf(...items: DocumentSummary[]): Page<DocumentSummary> {
  return { items, next: null, previous: null }
}

function hold(
  asked: Parameters<typeof documentListQuery>[0],
  page: Page<DocumentSummary>,
): void {
  client.setQueryData(documentListQuery(asked).queryKey, page)
}

function held(asked: Parameters<typeof documentListQuery>[0]) {
  const { queryKey } = documentListQuery(asked)
  return {
    names: client.getQueryData(queryKey)?.items.map(({ name }) => name),
    outOfDate: client.getQueryState(queryKey)?.isInvalidated,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  client = new QueryClient()
})

describe('a page of documents', () => {
  it('is asked for as the list shows it, and is one page however it is asked for', async () => {
    vi.mocked(listDocuments).mockResolvedValue(pageOf(PEAR))
    await client.fetchQuery(documentListQuery({}))
    expect(listDocuments).toHaveBeenCalledWith(
      { q: '', sort: 'order', limit: 50 },
      expect.any(AbortSignal),
    )
    expect(held({ sort: 'order' }).names).toEqual(['Pear'])
  })
})

describe('a row the server answered with', () => {
  it('takes the place of the one held, in every list that has it', () => {
    hold({}, pageOf(PEAR, FIG))
    hold({ sort: 'newest' }, pageOf(FIG))
    documentLists.put(client, { ...FIG, name: 'Date', detailsRevision: 1 })
    expect(held({})).toEqual({ names: ['Pear', 'Date'], outOfDate: false })
    expect(held({ sort: 'newest' }).names).toEqual(['Date'])
  })

  it('leaves the lists it may now stand elsewhere in to be read when next shown', () => {
    hold({ sort: 'changed', after: 'c' }, pageOf(PEAR, FIG))
    hold({ sort: 'name' }, pageOf(FIG, PEAR))
    documentLists.put(client, { ...FIG, revision: 1, updatedAt: '2026-02-01' })
    expect(held({ sort: 'changed', after: 'c' }).outOfDate).toBe(true)
    expect(held({ sort: 'name' }).outOfDate).toBe(false)
    documentLists.put(client, { ...FIG, revision: 1, name: 'Zebra' })
    expect(held({ sort: 'name' }).outOfDate).toBe(true)
  })

  it('goes first in the list by change, which then need not be read', () => {
    hold({ sort: 'changed' }, pageOf(PEAR, FIG))
    documentLists.put(client, { ...FIG, revision: 1, updatedAt: '2026-02-01' })
    expect(held({ sort: 'changed' })).toEqual({
      names: ['Fig', 'Pear'],
      outOfDate: false,
    })
  })

  it('never brings back an older one', () => {
    hold({}, pageOf({ ...FIG, name: 'Newer', detailsRevision: 2, revision: 5 }))
    documentLists.put(client, { ...FIG, detailsRevision: 1, revision: 5 })
    documentLists.put(client, { ...FIG, detailsRevision: 2, revision: 4 })
    expect(held({}).names).toEqual(['Newer'])
  })
})

describe('a new document', () => {
  it('stands first in the lists that start with the newest, without reading them', () => {
    for (const sort of ['order', 'changed', 'newest'] as const) {
      hold({ sort }, pageOf(PEAR))
    }
    documentLists.add(client, KIWI)
    for (const sort of ['order', 'changed', 'newest'] as const) {
      expect(held({ sort })).toEqual({
        names: ['Kiwi', 'Pear'],
        outOfDate: false,
      })
    }
  })

  it('has the lists read again where only the server knows its place', () => {
    hold({ sort: 'name' }, pageOf(PEAR))
    hold({ q: 'pe' }, pageOf(PEAR))
    hold({ limit: 1 }, pageOf(PEAR))
    hold({ after: 'c' }, pageOf(PEAR))
    documentLists.add(client, KIWI)
    for (const asked of [
      { sort: 'name' as const },
      { q: 'pe' },
      { limit: 1 },
      { after: 'c' },
    ]) {
      expect(held(asked)).toEqual({ names: ['Pear'], outOfDate: true })
    }
  })
})

describe('hearing that the list changed', () => {
  it('has the lists read again', async () => {
    hold({}, pageOf(PEAR))
    await documentLists.changed(client)
    expect(held({}).outOfDate).toBe(true)
  })

  it('waits while a change to them is being sent', async () => {
    hold({}, pageOf(PEAR))
    let finish = (): void => undefined
    const sending = client
      .getMutationCache()
      .build(client, {
        mutationKey: documentLists.detailsKey,
        mutationFn: () =>
          new Promise<void>((resolve) => {
            finish = resolve
          }),
      })
      .execute(undefined)
    await vi.waitFor(() => expect(client.isMutating()).toBe(1))
    const told = documentLists.changed(client)
    expect(held({}).outOfDate).toBe(false)
    finish()
    await sending
    await told
    expect(held({}).outOfDate).toBe(true)
  })
})
