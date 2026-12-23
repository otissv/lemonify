import { keepPreviousData, useQuery } from '@tanstack/react-query'

import {
  useItemChoices,
  usePlaceInList,
} from '@/features/create-from/use-item-choices'
import type { ItemChoices } from '@/features/create-from/use-item-choices'
import { documentListQuery } from '@/features/documents/documents-queries'

/** The User's documents to choose one from, a page at a time, but for `exclude`. */
export function useDocumentChoices(exclude: string): ItemChoices {
  const at = usePlaceInList()
  const result = useQuery({
    ...documentListQuery({ q: at.search, ...at.place }),
    placeholderData: keepPreviousData,
  })
  return useItemChoices({
    at,
    result,
    exclude,
    loadFailed: 'Your documents could not be loaded.',
    none: 'You have no other documents yet.',
    plural: 'documents',
  })
}
