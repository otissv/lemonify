import { useNavigate, useSearch } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo } from 'react'

import {
  SELECT_ALL,
  addressWith,
  paramsInAddress,
  saveParams,
  savedParams,
  withView,
} from '@/features/lists/list-params'
import type {
  ListOptions,
  ListParams,
  Search,
} from '@/features/lists/list-params'
import type { Sorts } from '@/features/lists/list-query'

export interface ListControls<TSort extends string> {
  /** What the list shows, with the order in force. */
  params: ListParams<TSort> & { sort: TSort }
  setSearch: (q: string) => void
  setSort: (sort: TSort) => void
  /** Shows the page after or before a cursor, or the first page when given neither. */
  goTo: (place: Pick<ListParams, 'after' | 'before'>) => void
  setSelectAll: (all: boolean) => void
}

/**
 * A list's search, order, page and select all, kept in the page's address and,
 * but for select all, in this browser (decision 20 of the API design). What
 * the address says is used first; a page opened with none of it gets what was
 * last chosen here. Only a choice made with these functions is saved, so
 * opening a link changes nothing. `options` must be the same object each time.
 */
export function useListParams<const TSorts extends Sorts>(
  options: ListOptions<TSorts>,
): ListControls<TSorts[number]> {
  type Sort = TSorts[number]
  const search: Search = useSearch({ strict: false })
  const navigate = useNavigate()
  const shown = useMemo(
    () => paramsInAddress(search, options),
    [search, options],
  )

  const write = useCallback(
    (params: ListParams<Sort>, replace: boolean): void => {
      void navigate({
        to: '.',
        search: ((current: Search) =>
          addressWith(current, options, params)) as never,
        replace,
      })
    },
    [navigate, options],
  )

  const choose = useCallback(
    (params: ListParams<Sort>, replace: boolean): void => {
      saveParams(options, params)
      write(params, replace)
    },
    [options, write],
  )

  const isBare = Object.keys(shown).length === 0
  useEffect(() => {
    if (!isBare) return
    const saved = savedParams(options)
    if (Object.keys(saved).length > 0) write(saved, true)
  }, [isBare, options, write])

  const setSearch = useCallback(
    (q: string): void => {
      // Each letter is not a step for the back button.
      choose(withView(shown, { q }), true)
    },
    [choose, shown],
  )
  const setSort = useCallback(
    (sort: Sort): void => {
      choose(withView(shown, { sort }), false)
    },
    [choose, shown],
  )
  const goTo = useCallback(
    ({ after, before }: Pick<ListParams, 'after' | 'before'>): void => {
      const { after: _after, before: _before, ...view } = shown
      const place =
        after !== undefined ? { after } : before !== undefined ? { before } : {}
      choose({ ...view, ...place }, true)
    },
    [choose, shown],
  )
  const setSelectAll = useCallback(
    (all: boolean): void => {
      const { select: _select, ...rest } = shown
      write(all ? { ...rest, select: SELECT_ALL } : rest, true)
    },
    [write, shown],
  )

  const [firstSort] = options.sorts
  const params = useMemo(
    () => ({ ...shown, sort: shown.sort ?? firstSort }),
    [shown, firstSort],
  )
  return { params, setSearch, setSort, goTo, setSelectAll }
}
