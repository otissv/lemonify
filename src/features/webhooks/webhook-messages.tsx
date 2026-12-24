import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { ListPager } from '@/features/lists/list-pager'
import type { PagePlace } from '@/features/lists/list-pager'
import {
  describeDelivery,
  describeMessage,
} from '@/features/webhooks/describe-webhook'
import { deliveriesQuery } from '@/features/webhooks/webhooks-queries'
import { errorMessage } from '@/lib/error-message'
import { relativeTime } from '@/lib/relative-time'

const LOAD_FAILED = 'The messages could not be loaded.'

interface WebhookMessagesProps {
  id: string
  webhookId: string
}

/** What was sent to a webhook and what became of it. */
export function WebhookMessages({
  id,
  webhookId,
}: WebhookMessagesProps): React.JSX.Element {
  const [place, setPlace] = useState<PagePlace>({})
  const { data, isError, error } = useQuery({
    ...deliveriesQuery(webhookId, place),
    placeholderData: keepPreviousData,
  })
  return (
    <section id={id} aria-label="Messages" className="flex flex-col gap-1 pl-3">
      {isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
      {data === undefined && !isError && (
        <p role="status" className="text-caption text-muted-foreground">
          Loading the messages…
        </p>
      )}
      {data?.items.length === 0 && (
        <p className="text-caption text-muted-foreground">
          Nothing was sent yet.
        </p>
      )}
      <ul className="text-caption divide-y">
        {data?.items.map((delivery) => (
          <li key={delivery.id} className="flex flex-col py-1.5">
            <span>
              {describeMessage(delivery)},{' '}
              {relativeTime(delivery.createdAt, new Date())}
            </span>
            <span className="text-muted-foreground">
              {describeDelivery(delivery)}
            </span>
          </li>
        ))}
      </ul>
      {data !== undefined && (
        <ListPager label="Pages of messages" page={data} onGoTo={setPlace} />
      )}
    </section>
  )
}
