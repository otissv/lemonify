import { activityListQuerySchema } from '@/features/activity/activity'
import type { ActivityEvent, ActivityView } from '@/features/activity/activity'
import type { Page } from '@/features/lists/list-query'

import type { ActivityDao, ActivityRecord } from '../dao/activity-dao.ts'
import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import type { Logger } from '../http/logger.ts'
import { currentCaller, currentRequestId } from '../http/request-scope.ts'
import { pageOf } from '../lists/page.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { checkedInput } from './checked-input.ts'

const BAD_LIST = 'That is not a way to list activity.'
const NOT_KEPT = 'What was done with an account could not be kept'
const MILLISECONDS_PER_DAY = 86_400_000

type ActivityServiceDependencies = {
  activity: ActivityDao
  clock: Clock
  ids: IdGenerator
  changes: ChangePublisher
  logger: Logger
}

function viewOf({ ownerId: _owner, ...view }: ActivityRecord): ActivityView {
  return view
}

/** What was done with each person's account: by whom, what, when and through what. */
export class ActivityService implements ActivityRecorder {
  readonly #deps: ActivityServiceDependencies

  constructor(deps: ActivityServiceDependencies) {
    this.#deps = deps
  }

  async record(userId: string, event: ActivityEvent): Promise<void> {
    const { activity, clock, ids, changes, logger } = this.#deps
    const { through, by } = currentCaller()
    try {
      await activity.insert({
        id: ids.next(),
        ownerId: userId,
        at: isoNow(clock),
        event,
        through,
        by,
        requestId: currentRequestId() ?? null,
      })
      changes.publish(userId, { type: 'activity.changed' })
    } catch (error) {
      logger.error(NOT_KEPT, {
        userId,
        event: JSON.stringify(event),
        through,
        by: by?.id ?? null,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** A page of what was done with the person's account. `input` is what the list takes, still to be checked. */
  async list(
    { userId }: Actor,
    input: unknown = {},
  ): Promise<Page<ActivityView>> {
    const query = checkedInput(activityListQuerySchema, input, BAD_LIST)
    const page = await pageOf(
      { ...query, q: '' },
      {
        descending: query.sort === 'newest',
        find: (request) => this.#deps.activity.listPage(userId, request),
        positionOf: ({ id, at }) => ({ key: at, id }),
      },
    )
    return { ...page, items: page.items.map(viewOf) }
  }

  /** Forgets what was done longer ago than this. */
  async sweep(retentionDays: number): Promise<number> {
    const { activity, clock } = this.#deps
    const cutoff = clock.now().getTime() - retentionDays * MILLISECONDS_PER_DAY
    return activity.deleteBefore(new Date(cutoff).toISOString())
  }
}
