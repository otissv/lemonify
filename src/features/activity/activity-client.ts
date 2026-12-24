import type { ActivityView } from '@/features/activity/activity'
import { appApi } from '@/features/api/app-api'
import type { Page } from '@/features/lists/list-query'
import type { PagePlace } from '@/features/lists/list-pager'

/** The website's call to the activity of the API. */
export function listActivity(
  query: PagePlace & { limit: number },
  signal?: AbortSignal,
): Promise<Page<ActivityView>> {
  return appApi.activity.list({ query }, { signal })
}
