import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type { PagePlace } from '@/features/lists/list-pager'
import type {
  DeliveryView,
  NewWebhook,
  WebhookView,
} from '@/features/webhooks/webhook'
import {
  createWebhook,
  listDeliveries,
  listWebhooks,
  removeWebhook,
  testWebhook,
  turnOnWebhook,
} from '@/features/webhooks/webhooks-client'
import { changesSettled } from '@/lib/query-settled'

/** Everything this tab has read about webhooks. */
const WEBHOOKS = ['webhooks'] as const
const CHANGES = [...WEBHOOKS, 'change'] as const
const MESSAGES_AT_ONCE = 10

export const webhooksQuery = queryOptions({
  queryKey: [...WEBHOOKS, 'list'] as const,
  queryFn: ({ signal }) => listWebhooks(signal),
})

const { queryKey } = webhooksQuery

/** A page of the messages sent to a webhook, or still to be sent, newest first. */
export function deliveriesQuery(id: string, place: PagePlace = {}) {
  return queryOptions({
    queryKey: [...WEBHOOKS, 'deliveries', id, place] as const,
    queryFn: ({ signal }) =>
      listDeliveries(id, { ...place, limit: MESSAGES_AT_ONCE }, signal),
  })
}

function replaceIn(
  webhooks: WebhookView[] | undefined,
  changed: WebhookView,
): WebhookView[] | undefined {
  return webhooks?.map((each) => (each.id === changed.id ? changed : each))
}

/** Makes a webhook and puts it at the top of the list, without its secret: that is only in the reply, which is forgotten as soon as nothing shows it. */
export function createWebhookOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: CHANGES,
    gcTime: 0,
    mutationFn: (asked: NewWebhook) => createWebhook(asked),
    onSuccess: async ({ secret: _secret, ...made }) => {
      await client.cancelQueries({ queryKey })
      const webhooks = client.getQueryData(queryKey)
      if (webhooks === undefined) {
        // Not waited for: the secret is shown as soon as it is made.
        void client.invalidateQueries({ queryKey })
        return
      }
      client.setQueryData(queryKey, [
        made,
        ...webhooks.filter(({ id }) => id !== made.id),
      ])
    },
  })
}

/** Takes the webhook out of the list at once; the list is read again when it could not be removed. */
export function removeWebhookOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: CHANGES,
    mutationFn: (id: string) => removeWebhook(id),
    onMutate: async (id) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData(queryKey, (webhooks) =>
        webhooks?.filter((webhook) => webhook.id !== id),
      )
    },
    onError: () => client.invalidateQueries({ queryKey }),
  })
}

/** Shows the webhook as on at once; the list is read again when it could not be turned on. */
export function turnOnWebhookOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: CHANGES,
    mutationFn: ({ id }: WebhookView) => turnOnWebhook(id),
    onMutate: async (webhook) => {
      await client.cancelQueries({ queryKey })
      const on = { ...webhook, turnedOffAt: null }
      client.setQueryData(queryKey, (webhooks) => replaceIn(webhooks, on))
    },
    onSuccess: (webhook) => {
      client.setQueryData(queryKey, (webhooks) => replaceIn(webhooks, webhook))
    },
    onError: () => client.invalidateQueries({ queryKey }),
  })
}

/** Has a test sent, and puts it at the top of the webhook's messages; what became of it comes over the live connection. */
export function testWebhookOptions(client: QueryClient) {
  return mutationOptions({
    mutationKey: CHANGES,
    mutationFn: (id: string) => testWebhook(id),
    onSuccess: async (made: DeliveryView, id) => {
      const newest = deliveriesQuery(id).queryKey
      await client.cancelQueries({ queryKey: newest })
      client.setQueryData(newest, (page) =>
        page === undefined
          ? page
          : {
              ...page,
              items: [
                made,
                ...page.items.filter((each) => each.id !== made.id),
              ],
            },
      )
    },
  })
}

/** Webhooks were made, removed or turned on somewhere else, or a message was sent: reads them again once none are being changed here. */
export async function webhooksChanged(client: QueryClient): Promise<void> {
  await changesSettled(client, CHANGES)
  await client.invalidateQueries({ queryKey: WEBHOOKS })
}
