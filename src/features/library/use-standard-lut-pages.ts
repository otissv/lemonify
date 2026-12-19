import { useCallback, useEffect, useRef, useState } from 'react'

import { listStandardLutPage } from '@/features/luts/lut-functions'
import type { LutSummary } from '@/features/luts/lut.schema'
import type { LutCategory } from '@/features/luts/standard-lut'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The standard LUTs could not be loaded.'

interface Pages {
  category: LutCategory | undefined
  luts: ReadonlyArray<LutSummary>
  /** Where the next page starts; undefined before the first, null after the last. */
  next: string | null | undefined
  error: string | null
}

function empty(category: LutCategory | undefined): Pages {
  return { category, luts: [], next: undefined, error: null }
}

/** A category's standard LUTs, read a page at a time; nothing for no category. */
export function useStandardLutPages(category: LutCategory | undefined) {
  const [pages, setPages] = useState(() => empty(category))
  const reading = useRef<LutCategory>(undefined)
  // Pages of the category shown before are dropped during the render, so they never show under the new one.
  const current = pages.category === category ? pages : empty(category)
  const { luts, next, error } = current

  const loadMore = useCallback(async (): Promise<void> => {
    if (category === undefined || next === null) return
    if (reading.current === category) return
    reading.current = category
    setPages({ category, luts, next, error: null })
    try {
      const page = await listStandardLutPage({
        data: { category, after: next },
      })
      if (reading.current !== category) return
      const read = [...luts, ...page.luts]
      setPages({ category, luts: read, next: page.next, error: null })
    } catch (caught) {
      if (reading.current !== category) return
      const reason = errorMessage(caught, LOAD_FAILED)
      setPages({ category, luts, next, error: reason })
    } finally {
      if (reading.current === category) reading.current = undefined
    }
  }, [category, luts, next])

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
