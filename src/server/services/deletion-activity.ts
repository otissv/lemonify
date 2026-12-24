import { ActivityAction, MOST_IDS_KEPT } from '@/features/activity/activity'
import type { DeletedKind } from '@/features/activity/activity'

import type { ActivityRecorder } from '../domain/activity-recorder.ts'

/** Keeps that a person's things were deleted together. One thing on its own is everyday work, and is not kept. */
export async function recordDeletion(
  activity: ActivityRecorder,
  userId: string,
  kind: DeletedKind,
  ids: ReadonlyArray<string>,
): Promise<void> {
  if (ids.length < 2) return
  await activity.record(userId, {
    action: ActivityAction.Deleted,
    kind,
    count: ids.length,
    ids: ids.slice(0, MOST_IDS_KEPT),
  })
}
