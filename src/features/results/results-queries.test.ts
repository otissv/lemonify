import type { QueryClient } from '@tanstack/react-query'
import { MutationObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { clearUnusedResults } from '@/features/render/renders-client'
import type { ResultView } from '@/features/results/result'
import {
  deleteResult,
  getResultUsage,
  listResults,
} from '@/features/results/results-client'
import {
  clearUnusedOptions,
  deleteResultOptions,
  resultListQuery,
  resultUsageQuery,
  resultsChanged,
} from '@/features/results/results-queries'

vi.mock('@/features/results/results-client', () => ({
  deleteResult: vi.fn(),
  getResultUsage: vi.fn(),
  listResults: vi.fn(),
}))
vi.mock('@/features/render/renders-client', () => ({
  clearUnusedResults: vi.fn(),
}))

const RESULT: ResultView = {
  id: 'r1',
  kind: 'export',
  fileName: 'one.webp',
  mediaType: 'image/webp',
  bytes: 10,
  documentId: 'd1',
  stepId: null,
  workflowRunId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
}
const OTHER: ResultView = { ...RESULT, id: 'r2' }
const PAGE = { items: [RESULT, OTHER], next: null, previous: null }
const LIST = resultListQuery({ documentId: 'd1' })

let client: QueryClient

const shown = (): string[] | undefined =>
  client.getQueryData(LIST.queryKey)?.items.map(({ id }) => id)
const isOutOfDate = (queryKey: readonly unknown[]): boolean | undefined =>
  client.getQueryState(queryKey)?.isInvalidated

beforeEach(async () => {
  client = createQueryClient()
  vi.mocked(listResults).mockResolvedValue(PAGE)
  vi.mocked(getResultUsage).mockResolvedValue({ usedBytes: 20, maxBytes: 100 })
  await client.prefetchQuery(LIST)
  await client.prefetchQuery(resultUsageQuery)
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('deleting a result', () => {
  it('takes it from the list, and its bytes from the space used, at once', async () => {
    vi.mocked(deleteResult).mockReturnValue(new Promise(() => undefined))

    void new MutationObserver(client, deleteResultOptions(client)).mutate(
      RESULT,
    )

    await vi.waitFor(() => expect(shown()).toEqual(['r2']))
    expect(client.getQueryData(resultUsageQuery.queryKey)).toEqual({
      usedBytes: 10,
      maxBytes: 100,
    })
    expect(deleteResult).toHaveBeenCalledWith('r1')
  })

  it('has both read again when it is refused', async () => {
    vi.mocked(deleteResult).mockRejectedValue(new Error('No.'))

    await expect(
      new MutationObserver(client, deleteResultOptions(client)).mutate(RESULT),
    ).rejects.toThrow('No.')

    expect(isOutOfDate(LIST.queryKey)).toBe(true)
    expect(isOutOfDate(resultUsageQuery.queryKey)).toBe(true)
  })
})

describe('results that changed', () => {
  it('are read again with the space used', async () => {
    await resultsChanged(client)

    expect(isOutOfDate(LIST.queryKey)).toBe(true)
    expect(isOutOfDate(resultUsageQuery.queryKey)).toBe(true)
  })

  it('are those of a document whose unused ones were cleared', async () => {
    vi.mocked(clearUnusedResults).mockResolvedValue({ removed: 2 })

    const cleared = await new MutationObserver(
      client,
      clearUnusedOptions(client),
    ).mutate('d1')

    expect(cleared).toEqual({ removed: 2 })
    expect(clearUnusedResults).toHaveBeenCalledWith('d1')
    expect(isOutOfDate(LIST.queryKey)).toBe(true)
  })
})
