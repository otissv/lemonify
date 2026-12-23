import type { ListOptions } from '@/features/lists/list-params'
import { LUT_SORTS, STANDARD_LUT_SORTS } from '@/features/luts/lut-requests'
import type { LutSort, StandardLutSort } from '@/features/luts/lut-requests'
import type { LutView } from '@/features/luts/luts-queries'
import { OWN_LUTS } from '@/features/luts/standard-catalogue'

export type AnyLutSort = LutSort | StandardLutSort
type AnyLutSorts = readonly [AnyLutSort, ...AnyLutSort[]]

const OWN_SORT_NAMES: Readonly<Record<LutSort, string>> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  name: 'Name',
}

const STANDARD_SORT_NAMES: Readonly<Record<StandardLutSort, string>> = {
  name: 'Name, A to Z',
  name_descending: 'Name, Z to A',
}

const OWN_LIST: ListOptions<AnyLutSorts> = { list: 'luts', sorts: LUT_SORTS }

const standardLists = new Map<string, ListOptions<AnyLutSorts>>()

/** The list a view shows, kept in the page's address. Each category and subcategory is a list of its own, so each keeps its own search, order and page. */
export function lutListOf({
  collection,
  subcategory,
}: LutView): ListOptions<AnyLutSorts> {
  if (collection === OWN_LUTS) return OWN_LIST
  const parts = ['luts', collection]
  if (subcategory !== undefined) parts.push(subcategory)
  const list = parts.join('.')
  const known = standardLists.get(list) ?? { list, sorts: STANDARD_LUT_SORTS }
  standardLists.set(list, known)
  return known
}

/** What each order of a view's list is called. */
export function lutSortNames({
  collection,
}: LutView): Readonly<Partial<Record<AnyLutSort, string>>> {
  return collection === OWN_LUTS ? OWN_SORT_NAMES : STANDARD_SORT_NAMES
}

/** How many LUTs a page holds. */
export const LUTS_PER_PAGE = 48
