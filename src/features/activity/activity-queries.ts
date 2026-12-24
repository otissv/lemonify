import { queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { listActivity } from '@/features/activity/activity-client'
import type { PagePlace } from '@/features/lists/list-pager'

const ACTIVITY = ['activity'] as const
const SHOWN_AT_ONCE = 20

/** A page of what was done with the person's account, newest first. */
export function activityQuery(place: PagePlace) {
  return queryOptions({
    queryKey: [...ACTIVITY, place] as const,
    queryFn: ({ signal }) =>
      listActivity({ ...place, limit: SHOWN_AT_ONCE }, signal),
  })
}

/** Something was done, here or somewhere else: reads the pages again. */
export function activityChanged(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: ACTIVITY })
}
