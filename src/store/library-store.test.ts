import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearUnusedResults } from '@/features/render/render-functions'
import type { ResultView } from '@/features/results/result'
import {
  deleteResult,
  getResultUsage,
  listResults,
} from '@/features/results/result-functions'
import { useLibraryStore } from '@/store/library-store'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/results/result-functions', () => ({
  listResults: vi.fn(),
  deleteResult: vi.fn(),
  getResultUsage: vi.fn(),
}))
vi.mock('@/features/render/render-functions', () => ({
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

const USAGE = { usedBytes: 10, maxBytes: 100 }

beforeEach(() => {
  resetStores()
  vi.mocked(getResultUsage).mockResolvedValue(USAGE)
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('the results of a document', () => {
  it('are read with the space used', async () => {
    vi.mocked(listResults).mockResolvedValue([RESULT])

    await useLibraryStore.getState().loadResults('d1')

    expect(listResults).toHaveBeenCalledWith({ data: { documentId: 'd1' } })
    expect(useLibraryStore.getState().results.d1).toEqual([RESULT])
    expect(useLibraryStore.getState().usage).toEqual(USAGE)
  })

  it('are read again for every document that has asked, and the version rises', async () => {
    vi.mocked(listResults).mockResolvedValue([RESULT])
    await useLibraryStore.getState().loadResults('d1')
    await useLibraryStore.getState().loadResults('d2')
    vi.mocked(listResults).mockClear()
    vi.mocked(listResults).mockResolvedValue([])

    await useLibraryStore.getState().refreshResults()

    expect(listResults).toHaveBeenCalledTimes(2)
    expect(useLibraryStore.getState().results.d1).toEqual([])
    expect(useLibraryStore.getState().resultsVersion).toBe(1)
  })

  it('go on when one list cannot be read again', async () => {
    vi.mocked(listResults).mockResolvedValue([RESULT])
    await useLibraryStore.getState().loadResults('d1')
    vi.mocked(listResults).mockRejectedValue(new Error('Offline.'))

    await expect(
      useLibraryStore.getState().refreshResults(),
    ).resolves.toBeUndefined()
    expect(useLibraryStore.getState().results.d1).toEqual([RESULT])
  })

  it('are read again after one is deleted', async () => {
    vi.mocked(listResults).mockResolvedValue([RESULT])
    vi.mocked(deleteResult).mockResolvedValue(undefined)
    await useLibraryStore.getState().loadResults('d1')
    vi.mocked(listResults).mockResolvedValue([])

    await useLibraryStore.getState().removeResult('r1')

    expect(deleteResult).toHaveBeenCalledWith({ data: { id: 'r1' } })
    expect(useLibraryStore.getState().results.d1).toEqual([])
  })

  it('say how many unused ones were cleared', async () => {
    vi.mocked(clearUnusedResults).mockResolvedValue({ removed: 2 })
    vi.mocked(listResults).mockResolvedValue([])

    const removed = await useLibraryStore.getState().clearUnusedResults('d1')

    expect(removed).toBe(2)
    expect(clearUnusedResults).toHaveBeenCalledWith({
      data: { documentId: 'd1' },
    })
  })

  it('are not read when the server cannot be reached, and the reason reaches the caller', async () => {
    vi.mocked(listResults).mockRejectedValue(new Error('Offline.'))

    await expect(useLibraryStore.getState().loadResults('d1')).rejects.toThrow(
      'Offline.',
    )
    expect(useLibraryStore.getState().results.d1).toBeUndefined()
  })
})

describe('forgetting a document or workflow', () => {
  it('drops its results and nothing else', async () => {
    vi.mocked(listResults).mockResolvedValue([RESULT])
    await useLibraryStore.getState().loadResults('d1')
    await useLibraryStore.getState().loadResults('d2')

    useLibraryStore.getState().forgetLibrary('d1')

    const state = useLibraryStore.getState()
    expect(state.results.d1).toBeUndefined()
    expect(state.results.d2).toEqual([RESULT])
  })
})
