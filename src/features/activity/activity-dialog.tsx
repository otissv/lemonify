import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { ActivityView } from '@/features/activity/activity'
import { activityQuery } from '@/features/activity/activity-queries'
import {
  describeActivity,
  describeThrough,
} from '@/features/activity/describe-activity'
import { ListPager } from '@/features/lists/list-pager'
import type { PagePlace } from '@/features/lists/list-pager'
import { errorMessage } from '@/lib/error-message'
import { relativeTime } from '@/lib/relative-time'
import { useUiStore } from '@/store/ui-store'

const LOAD_FAILED = 'Your activity could not be loaded.'

interface ActivityRowProps {
  activity: ActivityView
}

function ActivityRow({ activity }: ActivityRowProps): React.JSX.Element {
  const { at, event } = activity
  return (
    <li className="flex flex-col gap-0.5 py-2">
      <span className="text-body-md break-words">
        {describeActivity(event)}
      </span>
      <span className="text-caption text-muted-foreground">
        <time dateTime={at} title={new Date(at).toLocaleString('en-GB')}>
          {relativeTime(at, new Date())}
        </time>
        , {describeThrough(activity)}
      </span>
    </li>
  )
}

function ActivityList(): React.JSX.Element {
  const [place, setPlace] = useState<PagePlace>({})
  const { data, isError, error } = useQuery({
    ...activityQuery(place),
    placeholderData: keepPreviousData,
  })
  if (isError) {
    return (
      <p role="alert" className="text-caption text-destructive">
        {errorMessage(error, LOAD_FAILED)}
      </p>
    )
  }
  if (data === undefined) {
    return (
      <p role="status" className="text-caption text-muted-foreground">
        Loading your activity…
      </p>
    )
  }
  return (
    <>
      {data.items.length === 0 && (
        <p className="text-caption text-muted-foreground">Nothing yet.</p>
      )}
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto p-1">
        {data.items.map((activity) => (
          <ActivityRow key={activity.id} activity={activity} />
        ))}
      </ul>
      <ListPager label="Pages of activity" page={data} onGoTo={setPlace} />
    </>
  )
}

/** Account > Activity: what was done with the person's account, when and through what. */
export function ActivityDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.activityOpen)
  const setOpen = useUiStore((state) => state.setActivityOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Activity</DialogTitle>
          <DialogDescription>
            Sign-ins, keys, agents and webhooks, and when several things were
            deleted at once. Something you did not do? Cancel the key or remove
            the agent it was done with.
          </DialogDescription>
        </DialogHeader>
        <ActivityList />
      </DialogContent>
    </Dialog>
  )
}
