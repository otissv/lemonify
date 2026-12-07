import { getRouteApi } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useDebouncedCallback } from 'use-debounce'

import { librarySearchOf } from '@/features/library/library-search'

const libraryRoute = getRouteApi('/library')

/** How long the search box waits after the last key before writing the page address. */
const ADDRESS_WRITE_DELAY_MS = 250

/**
 * The library's search text, kept in the page address (UI persistence
 * decision 2). The box holds its own text so every key shows at once, and the
 * address follows a moment later; a change to the address from elsewhere
 * (back, forward, a link) replaces the text.
 */
export function useLibraryQuery(): readonly [string, (next: string) => void] {
  const navigate = libraryRoute.useNavigate()
  const addressQuery = libraryRoute.useSearch({
    select: (search) => search.q ?? '',
  })
  const [query, setQuery] = useState(addressQuery)
  const written = useRef(addressQuery)

  useEffect(() => {
    if (addressQuery === written.current) return
    written.current = addressQuery
    setQuery(addressQuery)
  }, [addressQuery])

  const writeAddress = useDebouncedCallback((next: string) => {
    written.current = next
    void navigate({ search: librarySearchOf(next), replace: true })
  }, ADDRESS_WRITE_DELAY_MS)

  function changeQuery(next: string): void {
    setQuery(next)
    writeAddress(next)
  }

  return [query, changeQuery]
}
