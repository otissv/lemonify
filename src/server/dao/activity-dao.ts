import type { ActivityView } from '@/features/activity/activity'

import type { PageRequest } from '../lists/page.ts'

export type ActivityRecord = ActivityView & { ownerId: string }

/** What was done with each User's account. Nothing in it can be changed, and it outlives the User. */
export interface ActivityDao {
  insert(record: ActivityRecord): Promise<void>
  /** One page of the owner's, by when it was done. */
  listPage(ownerId: string, request: PageRequest): Promise<ActivityRecord[]>
  /** Deletes what was done before `cutoff`. Returns how much went. */
  deleteBefore(cutoff: string): Promise<number>
}
