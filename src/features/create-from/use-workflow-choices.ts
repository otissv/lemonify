import { keepPreviousData, useQuery } from '@tanstack/react-query'

import {
  useItemChoices,
  usePlaceInList,
} from '@/features/create-from/use-item-choices'
import type { ItemChoices } from '@/features/create-from/use-item-choices'
import { workflowListQuery } from '@/features/workflows/workflows-queries'

/** The User's workflows to choose one from, a page at a time, but for `exclude`. */
export function useWorkflowChoices(exclude?: string): ItemChoices {
  const at = usePlaceInList()
  const result = useQuery({
    ...workflowListQuery({ q: at.search, ...at.place }),
    placeholderData: keepPreviousData,
  })
  return useItemChoices({
    at,
    result,
    exclude,
    loadFailed: 'Your workflows could not be loaded.',
    none:
      exclude === undefined
        ? 'You have no workflows yet.'
        : 'You have no other workflows yet.',
    plural: 'workflows',
  })
}
