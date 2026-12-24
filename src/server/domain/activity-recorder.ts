import type { ActivityEvent } from '@/features/activity/activity'

/** Remembers what was done with a person's account. */
export interface ActivityRecorder {
  /** Never fails: what was done is done, whether or not this could be written down. */
  record(userId: string, event: ActivityEvent): Promise<void>
}
