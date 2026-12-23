import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import type { Choice } from '@/features/create-from/choice-field'
import { usePlaceInList } from '@/features/create-from/use-item-choices'
import type { ItemChoices } from '@/features/create-from/use-item-choices'
import { imagesAskOf } from '@/features/sources/images-ask'
import { imagesQuery } from '@/features/sources/images-queries'
import { errorMessage } from '@/lib/error-message'

/** The value of the choice that leaves the image out. */
export const NO_IMAGE = ''

const NONE: Choice = { value: NO_IMAGE, label: 'None: leave it empty' }
const NO_PAGE = { next: null, previous: null }
const LOAD_FAILED = 'Your images could not be loaded.'

/** The User's images to choose one from, a page at a time, after a first choice that leaves it empty. The one chosen stays among them whatever is searched for next. */
export function useImageChoices(): ItemChoices & { chosen: Choice } {
  const at = usePlaceInList()
  const [chosen, setChosen] = useState(NONE)
  const { data, error, isPending } = useQuery({
    ...imagesQuery(imagesAskOf(at.search, at.place)),
    placeholderData: keepPreviousData,
  })

  const choices = [NONE]
  if (chosen.value !== NO_IMAGE) choices.push(chosen)
  for (const { id, fileName } of data?.items ?? []) {
    if (id !== chosen.value) choices.push({ value: id, label: fileName })
  }

  function handleChoose(id: string): void {
    setChosen(choices.find(({ value }) => value === id) ?? NONE)
  }

  return {
    choices,
    chosen,
    choose: handleChoose,
    search: at.search,
    setSearch: at.setSearch,
    page: data ?? NO_PAGE,
    goTo: at.goTo,
    loading: isPending,
    problem: error === null ? undefined : errorMessage(error, LOAD_FAILED),
  }
}
