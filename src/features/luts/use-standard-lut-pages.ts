import { useCallback, useEffect, useRef, useState } from 'react'

import { listStandardLutPage } from '@/features/luts/lut-functions'
import type { LutSummary } from '@/features/luts/lut.schema'
import type { LutView } from '@/features/luts/lut-collection'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The standard LUTs could not be loaded.'

interface Pages {
  /** The category and subcategory these pages are of. */
  shelf: string | undefined
  luts: ReadonlyArray<LutSummary>
  /** Where the next page starts; undefined before the first, null after the last. */
  next: string | null | undefined
  error: string | null
}

function empty(shelf: string | undefined): Pages {
  return { shelf, luts: [], next: undefined, error: null }
}

/** A view's standard LUTs, read a page at a time; nothing for no view. */
export function useStandardLutPages(view: LutView | undefined) {
  const category = view?.collection
  const subcategory = view?.subcategory
  const shelf =
    category === undefined ? undefined : `${category}/${subcategory ?? ''}`
  const [pages, setPages] = useState(() => empty(shelf))
  const reading = useRef<string>(undefined)
  // Pages of the shelf shown before are dropped during the render, so they never show under the new one.
  const current = pages.shelf === shelf ? pages : empty(shelf)
  const { luts, next, error } = current

  const loadMore = useCallback(async (): Promise<void> => {
    if (category === undefined || next === null) return
    if (reading.current === shelf) return
    reading.current = shelf
    setPages({ shelf, luts, next, error: null })
    try {
      const page = await listStandardLutPage({
        data: { category, subcategory, after: next },
      })
      if (reading.current !== shelf) return
      const read = [...luts, ...page.luts]
      setPages({ shelf, luts: read, next: page.next, error: null })
    } catch (caught) {
      if (reading.current !== shelf) return
      const reason = errorMessage(caught, LOAD_FAILED)
      setPages({ shelf, luts, next, error: reason })
    } finally {
      if (reading.current === shelf) reading.current = undefined
    }
  }, [shelf, category, subcategory, luts, next])

  // The first page is read at once; the rest wait for the end of the list.
  useEffect(() => {
    if (next === undefined && error === null) void loadMore()
  }, [next, error, loadMore])

  return {
    luts,
    error,
    hasMore: category !== undefined && next !== null && error === null,
    loadMore,
  }
}
