import { useCallback, useEffect, useMemo, useState } from 'react'

import {
  NO_SELECTION,
  SelectMode,
  atLeastOne,
  keepExisting,
  onlyAnchor,
  selectAll,
  selectImage,
} from '@/features/library/library-selection'
import type { Selection } from '@/features/lists/selection'

/** The items selected in a list. */
export type ChosenItems<TItem, TSort extends string = string> = {
  /** How many, those on other pages included. */
  count: number
  /** Those this page holds. */
  items: ReadonlyArray<TItem>
  /** What a request names them all as. */
  selection: Selection<TSort>
}

/** The item selected, when it is the only one. */
export function onlyItem<TItem>({
  count,
  items: [first],
}: ChosenItems<TItem>): TItem | undefined {
  return count === 1 ? first : undefined
}

export interface ListChoice<TItem, TSort extends string> {
  chosen: ChosenItems<TItem, TSort>
  chosenIds: ReadonlySet<string>
  /** Changes each time the person chooses, so what the last action said goes then, and not when a deleted item leaves the selection. */
  version: number
  select: (id: string, mode: SelectMode) => void
  selectEvery: () => void
  /** Keeps only the item last chosen. */
  narrow: () => void
}

const NONE_OUT: ReadonlySet<string> = new Set()

interface ChoosableList<TItem, TSort extends string> {
  /** The items on screen. */
  items: ReadonlyArray<TItem>
  /** How many there are, on every page. */
  total: number
  /** Whether there may be more than are known yet. */
  loading: boolean
  search: string
  sort: TSort
  /** Whether the items can be chosen as all there are; if not, choosing all names those on screen. */
  canSelectAll: boolean
  /** Whether the page's address says all there are, on whichever page, are selected. */
  allSelected: boolean
  setAllSelected: (all: boolean) => void
  /** Those being deleted, which come back when the server keeps them. */
  leaving: ReadonlyArray<string>
}

/**
 * Which items of a list are selected: some of those on screen, or all there
 * are but for those taken out, on whichever page they are (decision 21 of the
 * API design). Selecting all is in the page's address; the rest is kept only
 * while the page is open.
 */
export function useListChoice<
  TItem extends { id: string },
  TSort extends string,
>({
  items,
  total,
  loading,
  search,
  sort,
  canSelectAll,
  allSelected: allAsked,
  setAllSelected,
  leaving,
}: ChoosableList<TItem, TSort>): ListChoice<TItem, TSort> {
  // Until everything is found, all of it would be more than the person can see.
  const allSelected = allAsked && canSelectAll && !loading
  const shownIds = useMemo(() => items.map(({ id }) => id), [items])
  const [selection, setSelection] = useState(NO_SELECTION)
  const [out, setOut] = useState(NONE_OUT)
  const [version, setVersion] = useState(0)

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
    if (canSelectAll && !loading) setAllSelected(true)
  }, [canSelectAll, loading, setAllSelected, shownIds])

  const narrow = useCallback((): void => {
    setVersion((current) => current + 1)
    if (allSelected) setAllSelected(false)
    setSelection((current) => atLeastOne(onlyAnchor(current), shownIds))
  }, [allSelected, setAllSelected, shownIds])

  const chosen = useMemo<ChosenItems<TItem, TSort>>(() => {
    const held = items.filter(({ id }) => chosenIds.has(id))
    if (!allSelected) {
      const ids = held.map(({ id }) => id)
      return { count: held.length, items: held, selection: { ids } }
    }
    const words = search.trim()
    return {
      count: Math.max(0, total - out.size),
      items: held,
      selection: {
        all: true,
        ...(words === '' ? {} : { q: words }),
        sort,
        except: [...out],
        count: Math.max(0, total - out.size),
      },
    }
  }, [allSelected, chosenIds, items, out, search, sort, total])

  return { chosen, chosenIds, version, select, selectEvery, narrow }
}
