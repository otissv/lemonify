import { create } from 'zustand'

import { clearUnusedResults } from '@/features/render/render-functions'
import type { ResultUsage, ResultView } from '@/features/results/result'
import {
  deleteResult,
  getResultUsage,
  listResults,
} from '@/features/results/result-functions'
type Keyed<T> = Readonly<Record<string, T | undefined>>

interface LibraryStateData {
  /** The AI results and exports kept for each document that has asked, by document id. */
  results: Keyed<ReadonlyArray<ResultView>>
  usage: ResultUsage | undefined
  /** Raised each time the results are read again, so what depends on them (the small step pictures) is asked for again. */
  resultsVersion: number
}

interface LibraryStateActions {
  /** Reads the results of a document, and the space used. Throws when the server cannot be reached. */
  loadResults: (documentId: string) => Promise<void>
  /** Says the results changed, and reads again every list of results that has been read. */
  refreshResults: () => Promise<void>
  removeResult: (id: string) => Promise<void>
  /** Clears the AI results a document no longer uses; how many were removed. */
  clearUnusedResults: (documentId: string) => Promise<number>
  /** Drops the results held for a document that was deleted. */
  forgetLibrary: (id: string) => void
}

export type LibraryState = LibraryStateData & LibraryStateActions

export const INITIAL_LIBRARY_STATE: Readonly<LibraryStateData> = {
  results: {},
  usage: undefined,
  resultsVersion: 0,
}

function without<T>(
  record: Keyed<T>,
  id: string,
): Record<string, T | undefined> {
  const { [id]: _removed, ...rest } = record
  return rest
}

export const useLibraryStore = create<LibraryState>()((set, get) => {
  return {
    ...INITIAL_LIBRARY_STATE,
    loadResults: async (documentId) => {
      const [found, usage] = await Promise.all([
        listResults({ data: { documentId } }),
        getResultUsage(),
      ])
      set(({ results }) => ({
        results: { ...results, [documentId]: found },
        usage,
      }))
    },
    refreshResults: async () => {
      set(({ resultsVersion }) => ({ resultsVersion: resultsVersion + 1 }))
      await Promise.all(
        Object.keys(get().results).map((documentId) =>
          get()
            .loadResults(documentId)
            .catch(() => undefined),
        ),
      )
    },
    removeResult: async (id) => {
      await deleteResult({ data: { id } })
      await get().refreshResults()
    },
    clearUnusedResults: async (documentId) => {
      const { removed } = await clearUnusedResults({ data: { documentId } })
      await get().refreshResults()
      return removed
    },
    forgetLibrary: (id) => {
      set(({ results }) => ({ results: without(results, id) }))
    },
  }
})
