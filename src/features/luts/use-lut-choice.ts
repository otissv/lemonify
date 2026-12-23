import { useListChoice } from '@/features/library/list-choice'
import type { ChosenItems, ListChoice } from '@/features/library/list-choice'
import { useLeaving } from '@/features/lists/use-leaving'
import type { AnyLutSort } from '@/features/luts/lut-list'
import type { LutSummary } from '@/features/luts/lut.schema'
import { DELETE_LUTS_KEY } from '@/features/luts/luts-queries'
import type { LutsView } from '@/features/luts/use-luts-view'

/** The LUTs selected on the LUTs page. */
export type ChosenLuts = ChosenItems<LutSummary, AnyLutSort>

const NO_LUTS: ReadonlyArray<LutSummary> = []

/** Which LUTs of the LUTs page are selected. Nothing can be done to all the standard ones, so only the person's own can be chosen as all there are. */
export function useLutChoice({
  shown,
  loading,
  search,
  sort,
  isOwn,
  allSelected,
  setAllSelected,
}: LutsView): ListChoice<LutSummary, AnyLutSort> {
  return useListChoice({
    items: shown?.items ?? NO_LUTS,
    total: shown?.total ?? 0,
    loading,
    search,
    sort,
    canSelectAll: isOwn,
    allSelected,
    setAllSelected,
    leaving: useLeaving(DELETE_LUTS_KEY),
  })
}
