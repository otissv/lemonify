import { useCallback, useEffect, useMemo, useState } from 'react'

import type { SourceSummary } from '@/features/documents/document'
import {
  NO_SELECTION,
  SelectMode,
  atLeastOne,
  keepExisting,
  onlyAnchor,
  selectAll,
  selectImage,
} from '@/features/library/library-selection'
import type { LibraryView } from '@/features/library/use-library-view'
import type { ImageSelection } from '@/features/sources/image-requests'
import { useImagesLeaving } from '@/features/sources/use-images'

/** The images selected in the library. */
export type ChosenImages = {
  /** How many, those on other pages included. */
  count: number
  /** Those this page holds. */
  images: ReadonlyArray<SourceSummary>
  /** What a request names them all as. */
  selection: ImageSelection
}

/** The image selected, when it is the only one. */
export function onlyImage({
  count,
  images: [first],
}: ChosenImages): SourceSummary | undefined {
  return count === 1 ? first : undefined
}

export interface ImageChoice {
  chosen: ChosenImages
  chosenIds: ReadonlySet<string>
  /** Changes each time the person chooses, so what the last action said goes then, and not when a deleted image leaves the selection. */
  version: number
  select: (id: string, mode: SelectMode) => void
  selectEvery: () => void
  /** Keeps only the image last chosen. */
  narrow: () => void
}

const NO_IMAGES: ReadonlyArray<SourceSummary> = []
const NONE_OUT: ReadonlySet<string> = new Set()

type ChoosableView = Pick<
  LibraryView,
  | 'shown'
  | 'loading'
  | 'search'
  | 'sort'
  | 'similarId'
  | 'allSelected'
  | 'setAllSelected'
>

/**
 * Which images of the library page are selected: some of those on screen, or
 * all there are but for those taken out, on whichever page they are (decision
 * 21 of the API design). Selecting all is in the page's address; the rest is
 * kept only while the page is open.
 */
export function useImageChoice({
  shown,
  loading,
  search,
  sort,
  similarId,
  allSelected: allAsked,
  setAllSelected,
}: ChoosableView): ImageChoice {
  const images = shown?.items ?? NO_IMAGES
  const total = shown?.total ?? 0
  // Until everything is found, all of it would be more than the person can see.
  const allSelected = allAsked && !loading
  const shownIds = useMemo(() => images.map(({ id }) => id), [images])
  const [selection, setSelection] = useState(NO_SELECTION)
  const [out, setOut] = useState(NONE_OUT)
  const [version, setVersion] = useState(0)

  const leaving = useImagesLeaving()
  const visible = useMemo(
    () => atLeastOne(keepExisting(selection, shownIds), shownIds),
    [selection, shownIds],
  )

  useEffect(() => {
    setSelection((current) =>
      atLeastOne(keepExisting(current, [...shownIds, ...leaving]), shownIds),
    )
  }, [leaving, shownIds])

  // Those taken out were taken out of what was searched for then.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another search or another select all starts afresh
  useEffect(() => {
    setOut(NONE_OUT)
  }, [search, allAsked])

  const chosenIds = useMemo(
    () =>
      new Set(
        allSelected ? shownIds.filter((id) => !out.has(id)) : visible.ids,
      ),
    [allSelected, out, shownIds, visible.ids],
  )

  const select = useCallback(
    (id: string, mode: SelectMode): void => {
      setVersion((current) => current + 1)
      if (allSelected && mode === SelectMode.Toggle) {
        setOut((current) => {
          const next = new Set(current)
          if (!next.delete(id)) next.add(id)
          return next
        })
        return
      }
      if (allSelected) setAllSelected(false)
      setSelection((current) =>
        atLeastOne(selectImage(current, shownIds, id, mode), shownIds),
      )
    },
    [allSelected, setAllSelected, shownIds],
  )

  const selectEvery = useCallback((): void => {
    setVersion((current) => current + 1)
    setOut(NONE_OUT)
    setSelection((current) => selectAll(current, shownIds))
    // The images like one all come at once, so they are named.
    if (similarId === undefined && !loading) setAllSelected(true)
  }, [loading, setAllSelected, shownIds, similarId])

  const narrow = useCallback((): void => {
    setVersion((current) => current + 1)
    if (allSelected) setAllSelected(false)
    setSelection((current) => atLeastOne(onlyAnchor(current), shownIds))
  }, [allSelected, setAllSelected, shownIds])

  const chosen = useMemo<ChosenImages>(() => {
    const held = images.filter(({ id }) => chosenIds.has(id))
    if (!allSelected) {
      const ids = held.map(({ id }) => id)
      return { count: held.length, images: held, selection: { ids } }
    }
    const words = search.trim()
    return {
      count: Math.max(0, total - out.size),
      images: held,
      selection: {
        all: true,
        ...(words === '' ? {} : { q: words }),
        sort,
        except: [...out],
        count: Math.max(0, total - out.size),
      },
    }
  }, [allSelected, chosenIds, images, out, search, sort, total])

  return { chosen, chosenIds, version, select, selectEvery, narrow }
}
