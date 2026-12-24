import { MutationObserver } from '@tanstack/react-query'
import type { MutationObserverOptions } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { summaryOf } from '@/features/documents/document'
import {
  createDocument,
  createDocumentFromWorkflow,
  createDocumentsFromImages,
  importDocument,
} from '@/features/documents/documents-client'
import { documentListQuery } from '@/features/documents/documents-queries'
import {
  createDocumentOptions,
  documentFromWorkflowOptions,
  documentsFromImagesOptions,
  importDocumentOptions,
} from '@/features/documents/new-document-mutations'
import { imageUsageQuery } from '@/features/sources/images-queries'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import {
  documentPage,
  documentRow,
  documentView,
} from '@/test/document-fixtures'

vi.mock('@/features/documents/documents-client', () => ({
  createDocument: vi.fn(),
  createDocumentFromWorkflow: vi.fn(),
  createDocumentsFromImages: vi.fn(),
  importDocument: vi.fn(),
  listDocuments: vi.fn(),
}))

const OLD = documentRow('old', 'Old')
const MADE = documentView([], 'new', 'new.png')
const LIST = documentListQuery({ sort: 'newest' }).queryKey

let client = createQueryClient()

function run<TData, TAsk>(
  options: MutationObserverOptions<TData, Error, TAsk>,
  ask: TAsk,
): Promise<TData> {
  return new MutationObserver(client, options).mutate(ask)
}

function listed(): string[] | undefined {
  return client.getQueryData(LIST)?.items.map(({ id }) => id)
}

function isHeldByEditor(): boolean {
  return documentSession(usePipelineStore.getState(), MADE.id) !== undefined
}

beforeEach(() => {
  vi.resetAllMocks()
  resetStores()
  client = createQueryClient()
  client.setQueryData(LIST, documentPage(OLD))
})

describe('making a document', () => {
  it('puts it in the lists and the editor from the answer, however it is made', async () => {
    const file = new File(['{}'], 'a.lemonify')
    const ways = [
      async () => {
        vi.mocked(createDocument).mockResolvedValue(MADE)
        await run(createDocumentOptions(client), { sourceId: 'image' })
        expect(createDocument).toHaveBeenCalledWith({ sourceId: 'image' })
      },
      async () => {
        vi.mocked(importDocument).mockResolvedValue(MADE)
        await run(importDocumentOptions(client), file)
        expect(importDocument).toHaveBeenCalledWith(file)
      },
      async () => {
        vi.mocked(createDocumentFromWorkflow).mockResolvedValue(MADE)
        await run(documentFromWorkflowOptions(client), {
          workflowId: 'w1',
          name: 'New',
        })
        expect(createDocumentFromWorkflow).toHaveBeenCalledWith({
          workflowId: 'w1',
          name: 'New',
        })
      },
    ]
    for (const make of ways) {
      resetStores()
      client.setQueryData(LIST, documentPage(OLD))
      await make()
      expect(listed()).toEqual([MADE.id, OLD.id])
      expect(isHeldByEditor()).toBe(true)
    }
  })

  it('leaves the lists and the editor as they were when it is refused', async () => {
    vi.mocked(createDocument).mockRejectedValue(new Error('No room.'))

    await expect(
      run(createDocumentOptions(client), { sourceId: 'image' }),
    ).rejects.toThrow('No room.')

    expect(createDocument).toHaveBeenCalledTimes(1)
    expect(listed()).toEqual([OLD.id])
    expect(isHeldByEditor()).toBe(false)
  })

  it('of each of several images adds them all, and has what uses an image read again', async () => {
    const made = [MADE, documentView([], 'newer', 'newer.png')].map(summaryOf)
    vi.mocked(createDocumentsFromImages).mockResolvedValue(made)
    client.setQueryData(imageUsageQuery('image').queryKey, [])

    await run(documentsFromImagesOptions(client), { ids: ['image'] })

    expect(listed()).toEqual(['newer', MADE.id, OLD.id])
    expect(
      client.getQueryState(imageUsageQuery('image').queryKey)?.isInvalidated,
    ).toBe(true)
  })
})
