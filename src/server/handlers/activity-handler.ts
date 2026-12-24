import type { ActivityView } from '@/features/activity/activity'
import type { Page } from '@/features/lists/list-query'

import type { ActivityService } from '../services/activity-service.ts'
import type { HandlerContext } from './handler-context.ts'

export class ActivityHandler {
  readonly #activity: ActivityService

  constructor(activity: ActivityService) {
    this.#activity = activity
  }

  list({ actor, query }: HandlerContext): Promise<Page<ActivityView>> {
    return this.#activity.list(actor, query)
  }
}
