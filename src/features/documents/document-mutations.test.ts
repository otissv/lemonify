import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DocumentSummary } from '@/features/documents/document'
import { usedBySession } from '@/features/pipeline/pipeline-session'
import {
  deleteDocumentOptions,
  moveDocumentOptions,
  renameDocumentOptions,
} from '@/features/documents/document-mutations'
import {
  deleteDocument,
  listDocuments,
  updateDocument,
} from '@/features/documents/documents-client'
import {
  documentListQuery,
  documentLists,
} from '@/features/documents/documents-queries'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { documentRow, documentView } from '@/test/document-fixtures'

vi.mock('@/features/documents/documents-client', () => ({
  deleteDocument: vi.fn(),
  listDocuments: vi.fn(),
  updateDocument: vi.fn(),
}))

const PEAR = documentRow('1', 'Pear')
const FIG = documentRow('2', 'Fig')
const KIWI = documentRow('3', 'Kiwi')
const { queryKey } = documentListQuery({})

let client: QueryClient

function names(): string[] | undefined {
  return client.getQueryData(queryKey)?.items.map(({ name }) => name)
}

function rename(row: DocumentSummary, name: string): Promise<unknown> {
  return new MutationObserver(client, renameDocumentOptions(client)).mutate({
    row,
    name,
  })
}

/** Answers the next save when told to. */
function held() {
  let answer = (_row: DocumentSummary): void => undefined
  let refuse = (_error: Error): void => undefined
  vi.mocked(updateDocument).mockReturnValueOnce(
    new Promise((resolve, reject) => {
      answer = resolve
      refuse = reject
    }),
  )
  return {
    answer: (row: DocumentSummary) => answer(row),
    refuse: (error: Error) => refuse(error),
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  resetStores()
  client = new QueryClient()
  client.setQueryData(queryKey, {
    items: [PEAR, FIG, KIWI],
    next: null,
    previous: null,
  })
})

describe('renaming a document', () => {
  it('shows the name at once, then keeps what the server answered, without reading the list', async () => {
    const save = held()
    const done = rename(FIG, 'Date')
    await vi.waitFor(() => expect(names()).toEqual(['Pear', 'Date', 'Kiwi']))
    save.answer({ ...FIG, name: 'Date', detailsRevision: 1 })
    await done
    expect(updateDocument).toHaveBeenCalledWith('2', {
      detailsRevision: 0,
      name: 'Date',
    })
    expect(names()).toEqual(['Pear', 'Date', 'Kiwi'])
    expect(listDocuments).not.toHaveBeenCalled()
  })

  it('puts the old name back when it is refused', async () => {
    vi.mocked(updateDocument).mockRejectedValueOnce(new Error('No.'))
    await expect(rename(FIG, 'Date')).rejects.toThrow('No.')
    expect(names()).toEqual(['Pear', 'Fig', 'Kiwi'])
  })

  it('sends one at a time, each made on what the one before it left', async () => {
    const first = held()
    const second = held()
    const both = [rename(FIG, 'Date'), rename(FIG, 'Plum')]
    await vi.waitFor(() => expect(names()).toEqual(['Pear', 'Plum', 'Kiwi']))
    expect(updateDocument).toHaveBeenCalledTimes(1)
    first.answer({ ...FIG, name: 'Date', detailsRevision: 1 })
    await vi.waitFor(() => expect(updateDocument).toHaveBeenCalledTimes(2))
    expect(names()).toEqual(['Pear', 'Plum', 'Kiwi'])
    expect(updateDocument).toHaveBeenLastCalledWith('2', {
      detailsRevision: 1,
      name: 'Plum',
    })
    second.answer({ ...FIG, name: 'Plum', detailsRevision: 2 })
    await Promise.all(both)
    expect(names()).toEqual(['Pear', 'Plum', 'Kiwi'])
  })

  it('never shows the old name when the list is read again meanwhile', async () => {
    const save = held()
    const done = rename(FIG, 'Date')
    await vi.waitFor(() => expect(updateDocument).toHaveBeenCalled())
    const told = documentLists.changed(client)
    expect(names()).toEqual(['Pear', 'Date', 'Kiwi'])
    save.answer({ ...FIG, name: 'Date', detailsRevision: 1 })
    await done
    await told
    expect(names()).toEqual(['Pear', 'Date', 'Kiwi'])
  })

  it('renames it where it is open, and where a layer uses it', async () => {
    const store = usePipelineStore.getState()
    store.confirmDocument(documentView([], '2', 'Fig'), true)
    store.confirmDocument(
      {
        ...documentView([], '9'),
        used: [{ kind: 'document', id: '2', name: 'Fig' }],
      },
      true,
    )
    vi.mocked(updateDocument).mockResolvedValueOnce({
      ...FIG,
      name: 'Date',
      detailsRevision: 1,
    })
    await rename(FIG, 'Date')
    const { sessions } = usePipelineStore.getState()
    expect(sessions['2']?.confirmed.name).toBe('Date')
    expect(usedBySession(sessions['9'])[0]?.name).toBe('Date')
  })
})

describe('moving a document', () => {
  function move(
    row: DocumentSummary,
    place: { before: string } | { after: string },
  ) {
    return new MutationObserver(client, moveDocumentOptions(client)).mutate({
      row,
      place,
    })
  }

  it('shows it in its new place at once, and stays there', async () => {
    vi.mocked(updateDocument).mockResolvedValueOnce({
      ...KIWI,
      detailsRevision: 1,
    })
    const done = move(KIWI, { before: '1' })
    await vi.waitFor(() => expect(names()).toEqual(['Kiwi', 'Pear', 'Fig']))
    await done
    expect(names()).toEqual(['Kiwi', 'Pear', 'Fig'])
    expect(updateDocument).toHaveBeenCalledWith('3', {
      detailsRevision: 0,
      place: { before: '1' },
    })
    expect(listDocuments).not.toHaveBeenCalled()
  })

  it('goes back when it is refused', async () => {
    vi.mocked(updateDocument).mockRejectedValueOnce(new Error('No.'))
    await expect(move(PEAR, { after: '3' })).rejects.toThrow('No.')
    expect(names()).toEqual(['Pear', 'Fig', 'Kiwi'])
  })
})

describe('deleting a document', () => {
  function remove(row: DocumentSummary) {
    return new MutationObserver(client, deleteDocumentOptions(client)).mutate({
      row,
    })
  }

  it('takes it out of the list at once, and forgets what was open of it', async () => {
    usePipelineStore.getState().confirmDocument(documentView([], '2'), true)
    vi.mocked(deleteDocument).mockResolvedValueOnce()
    await remove(FIG)
    expect(names()).toEqual(['Pear', 'Kiwi'])
    expect(usePipelineStore.getState().sessions['2']).toBeUndefined()
    expect(listDocuments).not.toHaveBeenCalled()
  })

  it('puts it back where it was when it is refused', async () => {
    vi.mocked(deleteDocument).mockRejectedValueOnce(new Error('In use.'))
    await expect(remove(FIG)).rejects.toThrow('In use.')
    expect(names()).toEqual(['Pear', 'Fig', 'Kiwi'])
  })
})
