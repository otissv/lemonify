import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useCallback, useMemo } from 'react'

import type { PagePlace } from '@/features/lists/list-pager'
import type { Search } from '@/features/lists/list-params'
import { useListParams } from '@/features/lists/use-list-params'
import { lutListOf } from '@/features/luts/lut-list'
import type { AnyLutSort } from '@/features/luts/lut-list'
import type { LutPage } from '@/features/luts/lut.schema'
import { keepSameView, lutsQuery } from '@/features/luts/luts-queries'
import type { LutView } from '@/features/luts/luts-queries'
import { lutPlaceOf, lutViewIn, lutsAddress } from '@/features/luts/luts-route'
import { OWN_LUTS } from '@/features/luts/standard-catalogue'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'The LUTs could not be loaded.'

export interface LutsView {
  /** Which LUTs the page shows. */
  view: LutView
  isOwn: boolean
  /** The LUTs on screen; undefined until some are known. */
  shown: LutPage | undefined
  /** Whether what was asked for has not come yet. */
  loading: boolean
  error: string | null
  search: string
  sort: AnyLutSort
  isFirstPage: boolean
  /** Whether all of the person's own, on whichever page, are selected (decision 21 of the API design). */
  allSelected: boolean
  setView: (view: LutView) => void
  setSearch: (search: string) => void
  setSort: (sort: AnyLutSort) => void
  goTo: (place: PagePlace) => void
  setAllSelected: (all: boolean) => void
}

/** What the LUTs page shows: which LUTs, and their search, order, page and select all, kept in the page's address. */
export function useLutsView(): LutsView {
  const address: Search = useSearch({ strict: false })
  const { collection, subcategory } = lutViewIn(address)
  const view = useMemo(
    () => ({ collection, subcategory }),
    [collection, subcategory],
  )
  const { params, setSearch, setSort, goTo, setSelectAll } = useListParams(
    lutListOf(view),
  )
  const navigate = useNavigate()
  const page = lutsQuery(view, lutPlaceOf(params))
  const { data, error, isPlaceholderData, isPending } = useQuery({
    ...page,
    placeholderData: keepSameView(page.queryKey),
  })
  const setView = useCallback(
    (next: LutView): void => {
      void navigate({ to: '/luts', search: lutsAddress(next) as never })
    },
    [navigate],
  )

  return {
    view,
    isOwn: collection === OWN_LUTS,
    shown: data,
    loading: isPending || isPlaceholderData,
    error: error === null ? null : errorMessage(error, LOAD_FAILED),
    search: params.q ?? '',
    sort: params.sort,
    isFirstPage: params.after === undefined && params.before === undefined,
    allSelected: params.select !== undefined,
    setView,
    setSearch,
    setSort,
    goTo,
    setAllSelected: setSelectAll,
  }
}
