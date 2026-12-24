import { z } from 'zod'

import {
  describedInput,
  describedOutput,
  idParams,
} from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { pageSchema } from '@/features/lists/list-query'
import {
  deliveryListQuerySchema,
  deliverySchema,
  madeWebhookSchema,
  newWebhookSchema,
  webhookSchema,
} from '@/features/webhooks/webhook'

const WEBHOOKS = {
  inputStructure: 'detailed',
  tags: ['Webhooks'],
  isPersonOnly: true,
} as const

/** Where a person's apps are told that a job or run ended. Only the person can see or change it: a stolen key must not have their work sent elsewhere. */
export const webhooksContract = {
  list: endpoint({
    ...WEBHOOKS,
    method: 'GET',
    path: '/webhooks',
    summary: 'Your webhooks, newest first, without their secrets',
  }).output(z.array(webhookSchema)),
  create: endpoint(
    {
      ...WEBHOOKS,
      method: 'POST',
      path: '/webhooks',
      summary:
        'Makes a webhook: an address that is told when a job or run ends',
      description:
        'What its messages are signed with is in secret, this once: it cannot be read again. Sent again with the same Idempotency-Key it makes no second webhook, and answers answer_not_kept. The address starts with https:// and is on the public internet.',
      successStatus: 201,
      hasSecret: true,
    },
    ['invalid_input', 'limit_reached'],
  )
    .input(z.object({ body: describedInput(newWebhookSchema) }))
    .output(madeWebhookSchema),
  remove: endpoint(
    {
      ...WEBHOOKS,
      method: 'DELETE',
      path: '/webhooks/{id}',
      summary: 'Removes a webhook and its messages',
      successStatus: 204,
    },
    ['not_found'],
  ).input(z.object({ params: idParams })),
  turnOn: endpoint(
    {
      ...WEBHOOKS,
      method: 'POST',
      path: '/webhooks/{id}/turn-on',
      summary: 'Sends to a webhook again after it was turned off',
      description:
        'A webhook is turned off when a message was given up and none was taken since it was made, or when its address answers 410. Messages that were waiting are sent then.',
    },
    ['not_found'],
  )
    .input(z.object({ params: idParams }))
    .output(webhookSchema),
  test: endpoint(
    {
      ...WEBHOOKS,
      method: 'POST',
      path: '/webhooks/{id}/test',
      summary: 'Has a test message sent to a webhook',
      description:
        'It is sent within a few seconds. The list of messages says what became of it.',
      successStatus: 201,
    },
    ['not_found', 'conflict'],
  )
    .input(z.object({ params: idParams }))
    .output(deliverySchema),
  deliveries: endpoint(
    {
      ...WEBHOOKS,
      method: 'GET',
      path: '/webhooks/{id}/deliveries',
      summary: 'A page of the messages sent to a webhook, or still to be sent',
      description: 'Sorted by newest or oldest.',
    },
    ['invalid_input', 'invalid_cursor', 'not_found'],
  )
    .input(
      z.object({
        params: idParams,
        query: describedInput(deliveryListQuerySchema),
      }),
    )
    .output(describedOutput(pageSchema(deliverySchema))),
}
