import { useEffect, useMemo, useState } from 'react'
import { useDebounce } from 'use-debounce'

import {
  searchLibrary,
  searchWaiting,
  similarImages,
} from '@/features/sources/search-functions'
import type {
  LibraryMatch,
  LibrarySearchResults,
} from '@/features/sources/search-match'
import { errorMessage } from '@/lib/error-message'
import { useLibraryStore } from '@/store/library-store'

/** How long the search waits after the last key before asking the server, as the address does. */
const SEARCH_DELAY_MS = 250
const FAILED = 'The search could not be done.'

/** What is being asked: a search text, the image "More like this" started from, or neither. */
export type LibraryAsk =
  | { kind: 'search'; text: string }
  | { kind: 'similar'; sourceId: string }
  | { kind: 'none' }

export interface LibrarySearchState {
  /** What the matches answer; they are shown only while it is still what is asked. */
  answered: LibraryAsk | undefined
  /** Undefined until a search or "More like this" has answered. */
  matches: ReadonlyArray<LibraryMatch> | undefined
  /** How many images cannot be found by meaning yet (AI tools decision 80). */
  waiting: number
  notice: string | null
  error: string | null
}

const NOTHING: LibrarySearchState = {
  answered: undefined,
  matches: undefined,
  waiting: 0,
  notice: null,
  error: null,
}

export function sameAsk(a: LibraryAsk | undefined, b: LibraryAsk): boolean {
  if (a === undefined || a.kind !== b.kind) return false
  if (a.kind === 'search' && b.kind === 'search') return a.text === b.text
  if (a.kind === 'similar' && b.kind === 'similar')
    return a.sourceId === b.sourceId
  return true
}

/** The ask for the search box's text and the address's "More like this". */
export function libraryAsk(
  query: string,
  similarId: string | undefined,
): LibraryAsk {
  if (similarId !== undefined) return { kind: 'similar', sourceId: similarId }
  const text = query.trim()
  return text === '' ? { kind: 'none' } : { kind: 'search', text }
}

async function answer(ask: LibraryAsk): Promise<LibrarySearchResults> {
  if (ask.kind === 'search') return searchLibrary({ data: { q: ask.text } })
  if (ask.kind === 'similar')
    return similarImages({ data: { id: ask.sourceId } })
  return { matches: [], waiting: await searchWaiting(), notice: null }
}

/**
 * Asks the server what the library search finds, by file name and by meaning
 * (AI tools decision 81), or which images are most like one (decision 83),
 * and how many images still wait to be worked out (decision 80). Asked again
 * when pictures are added, deleted or worked out; an answer that comes after
 * the ask changed is dropped.
 */
export function useLibrarySearch(ask: LibraryAsk): LibrarySearchState {
  const [settled] = useDebounce(
    ask,
    ask.kind === 'search' ? SEARCH_DELAY_MS : 0,
    {
      equalityFn: (a, b) => sameAsk(a, b),
    },
  )
  const version = useLibraryStore((state) => state.searchVersion)
  const [state, setState] = useState<LibrarySearchState>(NOTHING)
  /** Asked again for the same ask when what it finds may have changed. */
  const request = useMemo(() => ({ ask: settled, version }), [settled, version])

  useEffect(() => {
    let current = true
    const { ask: asked } = request
    answer(asked)
      .then((results) => {
        if (!current) return
        setState({
          answered: asked,
          matches: asked.kind === 'none' ? undefined : results.matches,
          waiting: results.waiting,
          notice: results.notice,
          error: null,
        })
      })
      .catch((caught: unknown) => {
        if (!current) return
        setState((previous) => ({
          ...previous,
          answered: asked,
          matches: undefined,
          notice: null,
          error: asked.kind === 'none' ? null : errorMessage(caught, FAILED),
        }))
      })
    return () => {
      current = false
    }
  }, [request])

  return state
}
