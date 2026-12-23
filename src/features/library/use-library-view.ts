import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useCallback, useMemo } from 'react'

import { IMAGE_LIST } from '@/features/library/image-list'
import { libraryAskOf } from '@/features/library/library-route'
import { similarIdIn } from '@/features/library/library-search'
import type { PagePlace } from '@/features/lists/list-pager'
import { addressWith, saveParams } from '@/features/lists/list-params'
import type { ListParams, Search } from '@/features/lists/list-params'
import { useListParams } from '@/features/lists/use-list-params'
import type { ImageSort } from '@/features/sources/image-requests'
import {
  imagesQuery,
  searchWaitingQuery,
} from '@/features/sources/images-queries'
import type { ImagesAsk, ShownImages } from '@/features/sources/images-queries'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'Your images could not be loaded.'

export interface LibraryView {
  /** The images on screen; undefined until some are known. */
  shown: ShownImages | undefined
  /** Whether what was asked for has not all come yet. */
  loading: boolean
  /** How many images cannot be found by meaning yet (AI tools decision 80). */
  waiting: number
  error: string | null
  /** The words searched for, or none. */
  search: string
  sort: ImageSort
  /** The image the others shown are like, or none (AI tools decision 83). */
  similarId: string | undefined
  isFirstPage: boolean
  /** Whether every image there is, on whichever page, is selected (decision 21 of the API design). */
  allSelected: boolean
  setSearch: (search: string) => void
  setSort: (sort: ImageSort) => void
  goTo: (place: PagePlace) => void
  setAllSelected: (all: boolean) => void
  /** Leaves the images like one for the whole library. */
  showAll: () => void
}

/** Images as asked for. What a search finds by words shows first, as finding by meaning can take a moment. */
function useShownImages(ask: ImagesAsk) {
  const all = useQuery({
    ...imagesQuery(ask),
    placeholderData: ask.kind === 'similar' ? undefined : keepPreviousData,
  })
  const complete = all.isPlaceholderData ? undefined : all.data
  const isFinding = ask.kind === 'search' && complete === undefined
  const byWords = useQuery({
    ...imagesQuery(isFinding ? { ...ask, byMeaning: false } : ask),
    enabled: isFinding && all.error === null,
  })
  return {
    shown: complete ?? (isFinding ? byWords.data : undefined) ?? all.data,
    loading: complete === undefined && all.error === null,
    error: all.error,
  }
}

/** What the library page shows: its search, order, page and select all, kept in the page's address, and the images they ask for. */
export function useLibraryView(): LibraryView {
  const { params, setSearch, setSort, goTo, setSelectAll } =
    useListParams(IMAGE_LIST)
  const navigate = useNavigate()
  const address: Search = useSearch({ strict: false })
  const similarId = similarIdIn(address)
  const ask = useMemo(
    () => libraryAskOf(params, similarId),
    [params, similarId],
  )
  const { shown, loading, error } = useShownImages(ask)
  const { data: waiting } = useQuery(searchWaitingQuery)

  const leaveSimilar = useCallback(
    (next: ListParams<ImageSort>): void => {
      saveParams(IMAGE_LIST, next)
      void navigate({
        to: '.',
        search: ((current: Search) => ({
          ...addressWith(current, IMAGE_LIST, next),
          similar: undefined,
        })) as never,
      })
    },
    [navigate],
  )
  const { sort } = params
  const handleSearch = useCallback(
    (q: string): void => {
      if (similarId === undefined) setSearch(q)
      else if (q !== '') leaveSimilar({ q, sort })
    },
    [leaveSimilar, setSearch, similarId, sort],
  )
  const showAll = useCallback(
    () => leaveSimilar({ sort }),
    [leaveSimilar, sort],
  )

  return {
    shown,
    loading,
    waiting: waiting?.waiting ?? 0,
    error: error === null ? null : errorMessage(error, LOAD_FAILED),
    search: similarId === undefined ? (params.q ?? '') : '',
    sort,
    similarId,
    isFirstPage: params.after === undefined && params.before === undefined,
    allSelected: similarId === undefined && params.select !== undefined,
    setSearch: handleSearch,
    setSort,
    goTo,
    setAllSelected: setSelectAll,
    showAll,
  }
}
