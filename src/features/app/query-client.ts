import { QueryClient } from '@tanstack/react-query'

import { setDrawingDefaults } from '@/features/documents/drawing-queries'
import { setServerPictureDefaults } from '@/features/documents/server-pictures'

const LAST_REFUSAL_STATUS = 499
const MAX_TRIES = 2

function wasRefused(error: Error): boolean {
  return (
    'status' in error &&
    typeof error.status === 'number' &&
    error.status <= LAST_REFUSAL_STATUS
  )
}

/**
 * Holds everything read from the server: one for each tab, and one for each
 * request while a page is made there, so no person's data reaches another
 * (decision 1 of the server data to-do). What was read stays good until a
 * change or a live update says otherwise, so nothing is asked for twice.
 */
export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: Infinity,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        retry: (failures, error) => failures < MAX_TRIES && !wasRefused(error),
      },
    },
  })
  setDrawingDefaults(client)
  setServerPictureDefaults(client)
  return client
}
