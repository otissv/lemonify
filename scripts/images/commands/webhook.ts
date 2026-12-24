import { z } from 'zod'

import {
  DELIVERY_SORTS,
  WebhookEvent,
} from '../../../src/features/webhooks/webhook.ts'
import type {
  DeliveryView,
  WebhookView,
} from '../../../src/features/webhooks/webhook.ts'
import { defineAppCommand } from '../app-command.ts'
import {
  PAGE_FLAGS,
  PAGE_SHAPE,
  PAGE_SYNOPSIS,
  pageHelp,
} from './list-flags.ts'

const SENT_BY =
  'The web server sends it, or `worker` when no server is running.'

function lineOf(webhook: WebhookView): string {
  const { id, url, events, lastDeliveredAt, turnedOffAt } = webhook
  const used =
    lastDeliveredAt === null
      ? 'never took one'
      : `last took one ${lastDeliveredAt}`
  const state = turnedOffAt === null ? used : `turned off ${turnedOffAt}`
  return `${id}  ${url}  ${events.join(', ')}  ${state}`
}

function deliveryLineOf(delivery: DeliveryView): string {
  const { id, type, subjectId, state, attempts, createdAt } = delivery
  const { nextAttemptAt, problem } = delivery
  const parts = [createdAt, type, subjectId ?? '-', state, `sent ${attempts}×`]
  if (problem !== null) parts.push(problem)
  if (nextAttemptAt !== null) parts.push(`next ${nextAttemptAt}`)
  return [...parts, id].join('  ')
}

export const webhookCreateCommand = defineAppCommand({
  name: 'webhook create',
  summary: 'Have an app told when a job or run ends',
  synopsis: '<url> [--event <what>]...',
  help: `Makes a webhook: from then on the address is sent a message each time one of
your exports, AI steps or workflow runs ends. Prints the secret its messages are
signed with, this once: it cannot be shown again. The address starts with
https:// and is on the public internet.

A message that is not taken is sent again after 5 seconds, 30 seconds, 2
minutes, 10 minutes, 1 hour, 6 hours and 24 hours. When one is given up and
none was taken since it was made, the webhook is turned off.

Options:
  --event <what>       ${Object.values(WebhookEvent).join(' or ')}; give it
                       again for more (default: both)`,
  shape: {
    url: z.string(),
    event: z.array(z.string()).default(Object.values(WebhookEvent)),
  },
  positionals: ['url'],
  flags: { event: { type: 'string', multiple: true } },
  async run({ app, actor, options: { url, event } }) {
    return { webhook: await app.webhooks.create(actor, { url, events: event }) }
  },
  format: ({ webhook }) =>
    `${webhook.secret}\n\nKeep it now: it cannot be shown again.\n${lineOf(webhook)}`,
})

export const webhookListCommand = defineAppCommand({
  name: 'webhook list',
  summary: 'List your webhooks',
  synopsis: '',
  help: `Lists your webhooks, newest first: the id, the address, what it is told, and
when it last took a message or was turned off.`,
  shape: {},
  async run({ app, actor }) {
    return { webhooks: await app.webhooks.list(actor) }
  },
  format: ({ webhooks }) =>
    webhooks.length === 0
      ? 'You have no webhooks.'
      : webhooks.map(lineOf).join('\n'),
})

const ONE = {
  shape: { webhookId: z.string().min(1) },
  positionals: ['webhookId'],
} as const

export const webhookRemoveCommand = defineAppCommand({
  ...ONE,
  name: 'webhook remove',
  summary: 'Remove a webhook',
  synopsis: '<webhookId>',
  help: 'Removes a webhook and its messages. Nothing more is sent to it. `webhook list` shows the ids.',
  async run({ app, actor, options: { webhookId } }) {
    await app.webhooks.remove(actor, webhookId)
    return { removed: webhookId }
  },
  format: ({ removed }) => `Removed ${removed}.`,
})

export const webhookTurnOnCommand = defineAppCommand({
  ...ONE,
  name: 'webhook turn-on',
  summary: 'Send to a webhook again after it was turned off',
  synopsis: '<webhookId>',
  help: `Turns a webhook on again, once its app is back. The messages that were waiting
are sent then; those given up are not.`,
  async run({ app, actor, options: { webhookId } }) {
    return { webhook: await app.webhooks.turnOn(actor, webhookId) }
  },
  format: ({ webhook }) => lineOf(webhook),
})

export const webhookTestCommand = defineAppCommand({
  ...ONE,
  name: 'webhook test',
  summary: 'Have a test message sent to a webhook',
  synopsis: '<webhookId>',
  help: `Has a message sent that says only that it is a test. ${SENT_BY}
\`webhook deliveries\` shows what became of it.`,
  async run({ app, actor, options: { webhookId } }) {
    return { delivery: await app.webhooks.test(actor, webhookId) }
  },
  format: ({ delivery }) => `Queued ${delivery.id}. ${SENT_BY}`,
})

export const webhookDeliveriesCommand = defineAppCommand({
  name: 'webhook deliveries',
  summary: 'List the messages sent to a webhook, or still to be sent',
  synopsis: `<webhookId> ${PAGE_SYNOPSIS}`,
  help: `Lists a page of a webhook's messages, newest first: when each was made, what it
says, about which job or run, whether it was delivered, is waiting or failed,
how often it was sent, and why the last try was not taken.

Options:
${pageHelp(`${DELIVERY_SORTS.join(' (the default) or ')}, by when it was made`)}`,
  shape: { ...ONE.shape, ...PAGE_SHAPE },
  positionals: ['webhookId'],
  flags: { ...PAGE_FLAGS },
  async run({ app, actor, options }) {
    const { webhookId, sort, limit, after, before } = options
    const query = { sort, limit, after, before }
    const page = await app.webhooks.deliveries(actor, webhookId, query)
    return { deliveries: page.items, next: page.next, previous: page.previous }
  },
  format: ({ deliveries, next }) => {
    if (deliveries.length === 0) return 'Nothing yet.'
    const lines = deliveries.map(deliveryLineOf)
    if (next !== null) lines.push(`Next page: --after ${next}`)
    return lines.join('\n')
  },
})
