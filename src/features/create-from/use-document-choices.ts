import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { Choice } from '@/features/create-from/choice-field'
import type { DocumentSummary } from '@/features/documents/document'
import { documentListQuery } from '@/features/documents/documents-queries'
import type { PagePlace } from '@/features/lists/list-pager'
import type { Page } from '@/features/lists/list-query'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'Your documents could not be loaded.'
const NO_DOCUMENTS = 'You have no other documents yet.'
const NO_PAGE = { next: null, previous: null }

export interface DocumentChoices {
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

function choicesOf(
  items: ReadonlyArray<DocumentSummary>,
  exclude: string,
): Choice[] {
  const choices: Choice[] = []
  for (const { id, name } of items) {
    if (id !== exclude) choices.push({ value: id, label: name })
  }
  return choices
}

/** The User's documents to choose one from, a page at a time, but for `exclude`. */
export function useDocumentChoices(exclude: string): DocumentChoices {
  const [search, setSearch] = useState('')
  const [place, setPlace] = useState<PagePlace>({})
  const [chosenId, choose] = useState<string | undefined>(undefined)
  const { data, error, isPending } = useQuery({
    ...documentListQuery({ q: search, ...place }),
    placeholderData: keepPreviousData,
  })
  const choices = choicesOf(data?.items ?? [], exclude)

  function handleSearch(next: string): void {
    setSearch(next)
    setPlace({})
  }

  function problemOf(): string | undefined {
    if (error !== null) return errorMessage(error, LOAD_FAILED)
    if (isPending || choices.length > 0) return undefined
    if (search.trim() !== '') return `No documents match “${search.trim()}”.`
    return data?.next === null ? NO_DOCUMENTS : undefined
  }

  return {
    choices,
    chosen: choices.find(({ value }) => value === chosenId) ?? choices[0],
    choose,
    search,
    setSearch: handleSearch,
    page: data ?? NO_PAGE,
    goTo: setPlace,
    loading: isPending,
    problem: problemOf(),
  }
}
