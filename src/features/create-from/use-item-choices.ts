import { useState } from 'react'

import type { Choice } from '@/features/create-from/choice-field'
import type { PagePlace } from '@/features/lists/list-pager'
import type { Page } from '@/features/lists/list-query'
import { errorMessage } from '@/lib/error-message'

const NO_PAGE = { next: null, previous: null }

type NamedRow = { id: string; name: string }

export interface ItemChoices {
  choices: ReadonlyArray<Choice>
  /** The one chosen, the first until another is; undefined while there is none. */
  chosen: Choice | undefined
  choose: (id: string) => void
  search: string
  setSearch: (search: string) => void
  page: Pick<Page<unknown>, 'next' | 'previous'>
  goTo: (place: PagePlace) => void
  loading: boolean
  /** Why there is nothing to choose. */
  problem: string | undefined
}

export interface PlaceInList {
  search: string
  place: PagePlace
  setSearch: (search: string) => void
  goTo: (place: PagePlace) => void
}

/** What a dialog's list is searched for and which page of it is shown, kept only while the dialog is open. */
export function usePlaceInList(): PlaceInList {
  const [search, setSearch] = useState('')
  const [place, goTo] = useState<PagePlace>({})

  function handleSearch(next: string): void {
    setSearch(next)
    goTo({})
  }

  return { search, place, setSearch: handleSearch, goTo }
}

type ItemChoicesOptions = {
  at: PlaceInList
  /** The page of the list at that place. */
  result: {
    data: Page<NamedRow> | undefined
    error: Error | null
    isPending: boolean
  }
  /** Left out of the list: the item the new step goes in. */
  exclude?: string
  loadFailed: string
  /** What to say when there is none to choose. */
  none: string
  /** What the items are called, as in "No workflows match". */
  plural: string
}

function choicesOf(
  items: ReadonlyArray<NamedRow>,
  exclude: string | undefined,
): Choice[] {
  const choices: Choice[] = []
  for (const { id, name } of items) {
    if (id !== exclude) choices.push({ value: id, label: name })
  }
  return choices
}

/** The User's documents or workflows to choose one from, a page at a time. */
export function useItemChoices({
  at,
  result: { data, error, isPending },
  exclude,
  loadFailed,
  none,
  plural,
}: ItemChoicesOptions): ItemChoices {
  const [chosenId, choose] = useState<string | undefined>(undefined)
  const choices = choicesOf(data?.items ?? [], exclude)

  function problemOf(): string | undefined {
    if (error !== null) return errorMessage(error, loadFailed)
    if (isPending || choices.length > 0) return undefined
    const wanted = at.search.trim()
    if (wanted !== '') return `No ${plural} match “${wanted}”.`
    return data?.next === null ? none : undefined
  }

  return {
    choices,
    chosen: choices.find(({ value }) => value === chosenId) ?? choices[0],
    choose,
    search: at.search,
    setSearch: at.setSearch,
    page: data ?? NO_PAGE,
    goTo: at.goTo,
    loading: isPending,
    problem: problemOf(),
  }
}
