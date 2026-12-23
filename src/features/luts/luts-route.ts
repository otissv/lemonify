import type { QueryClient } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'

import {
  listsInAddress,
  paramsInAddress,
  savedAddress,
} from '@/features/lists/list-params'
import type { ListParams, Search } from '@/features/lists/list-params'
import { LUTS_PER_PAGE, lutListOf } from '@/features/luts/lut-list'
import { lutCategoriesQuery, lutsQuery } from '@/features/luts/luts-queries'
import type { LutPlace, LutView } from '@/features/luts/luts-queries'
import { OWN_LUTS } from '@/features/luts/standard-catalogue'

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** Which LUTs the page's address shows: the person's own unless it names a collection. */
export function lutViewIn(search: Search): LutView {
  const collection = text(search.collection) ?? OWN_LUTS
  if (collection === OWN_LUTS) return { collection }
  const subcategory = text(search.subcategory)
  return subcategory === undefined
    ? { collection }
    : { collection, subcategory }
}

/** The address search that shows a view, from its start. */
export function lutsAddress({ collection, subcategory }: LutView): Search {
  return collection === OWN_LUTS ? {} : { collection, subcategory }
}

/** For the LUTs page's `validateSearch`: which LUTs it shows and that list, what is not valid dropped. */
export function lutsSearch(search: Search): Search {
  const view = lutViewIn(search)
  return {
    ...listsInAddress(lutListOf(view))(search),
    collection: undefined,
    subcategory: undefined,
    ...lutsAddress(view),
  }
}

/** The page of the list the address asks for. */
export function lutPlaceOf({ q, sort, after, before }: ListParams): LutPlace {
  return { q, sort, after, before, limit: LUTS_PER_PAGE }
}

/** For the LUTs page's `beforeLoad`, as `openSavedDocumentList` is for documents. */
export function openSavedLuts(search: Search): void {
  const saved = savedAddress(search, lutListOf(lutViewIn(search)))
  if (saved === undefined) return
  throw redirect({ to: '/luts', search: saved as never, replace: true })
}

/** For the LUTs page's `loader`: the LUTs its address asks for, and the categories. */
export async function loadLuts(
  client: QueryClient,
  search: Search,
): Promise<void> {
  const view = lutViewIn(search)
  const params = paramsInAddress(search, lutListOf(view))
  await Promise.all([
    client.prefetchQuery(lutsQuery(view, lutPlaceOf(params))),
    client.prefetchQuery(lutCategoriesQuery),
  ])
}
