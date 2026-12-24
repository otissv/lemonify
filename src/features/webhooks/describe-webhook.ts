import {
  DeliveryState,
  TEST_EVENT,
  WebhookEvent,
} from '@/features/webhooks/webhook'
import type {
  DeliveryType,
  DeliveryView,
  WebhookView,
} from '@/features/webhooks/webhook'
import { relativeTime } from '@/lib/relative-time'

/** What a webhook can be told of, as a person chooses it. */
export const EVENT_LABELS: Readonly<Record<WebhookEvent, string>> = {
  [WebhookEvent.JobFinished]: 'An export or AI step ends',
  [WebhookEvent.RunFinished]: 'A workflow run ends',
}

const TOLD_OF: Readonly<Record<WebhookEvent, ReadonlyArray<string>>> = {
  [WebhookEvent.JobFinished]: ['exports', 'AI steps'],
  [WebhookEvent.RunFinished]: ['workflow runs'],
}

const LIST = new Intl.ListFormat('en-GB')

const MESSAGES: Readonly<Record<DeliveryType, string>> = {
  [WebhookEvent.JobFinished]: 'An export or AI step ended',
  [WebhookEvent.RunFinished]: 'A workflow run ended',
  [TEST_EVENT]: 'Test',
}

/** What a webhook is told of and how it is doing. */
export function describeWebhook(
  { events, lastDeliveredAt, turnedOffAt }: WebhookView,
  now: Date,
): string {
  const told = `Told of ${LIST.format(events.flatMap((event) => TOLD_OF[event]))}`
  if (turnedOffAt !== null) {
    return `${told} · Turned off ${relativeTime(turnedOffAt, now)}`
  }
  if (lastDeliveredAt === null) return `${told} · No message taken yet`
  return `${told} · Last took a message ${relativeTime(lastDeliveredAt, now)}`
}

/** What a message says. */
export function describeMessage({ type }: DeliveryView): string {
  return MESSAGES[type]
}

function tries(attempts: number): string {
  return attempts === 1 ? '1 try' : `${attempts} tries`
}

/** What became of a message. */
export function describeDelivery(delivery: DeliveryView): string {
  const { state, attempts, problem } = delivery
  switch (state) {
    case DeliveryState.Delivered:
      return attempts === 1 ? 'Delivered' : `Delivered after ${tries(attempts)}`
    case DeliveryState.Failed:
      return `Given up after ${tries(attempts)}. ${problem ?? ''}`.trim()
    case DeliveryState.Waiting:
      return problem === null
        ? 'Being sent'
        : `Not taken after ${tries(attempts)}, and will be sent again. ${problem}`
  }
}
