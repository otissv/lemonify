import { describe, expect, it } from 'vitest'

import {
  describeDelivery,
  describeWebhook,
} from '@/features/webhooks/describe-webhook'
import {
  DeliveryState,
  TEST_EVENT,
  WebhookEvent,
} from '@/features/webhooks/webhook'
import type { DeliveryView, WebhookView } from '@/features/webhooks/webhook'

const NOW = new Date('2026-01-01T12:00:00.000Z')
const WEBHOOK: WebhookView = {
  id: 'w1',
  url: 'https://app.example/hooks',
  events: [WebhookEvent.JobFinished, WebhookEvent.RunFinished],
  createdAt: '2026-01-01T00:00:00.000Z',
  lastDeliveredAt: null,
  turnedOffAt: null,
}
const DELIVERY: DeliveryView = {
  id: 'd1',
  type: TEST_EVENT,
  subjectId: null,
  state: DeliveryState.Waiting,
  attempts: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  nextAttemptAt: '2026-01-01T00:00:00.000Z',
  problem: null,
  finishedAt: null,
}

describe('a webhook', () => {
  it('says what it is told of, and when it last took a message', () => {
    expect(describeWebhook(WEBHOOK, NOW)).toBe(
      'Told of exports, AI steps and workflow runs · No message taken yet',
    )
    const lastDeliveredAt = '2026-01-01T11:00:00.000Z'
    const working = {
      ...WEBHOOK,
      events: [WebhookEvent.RunFinished],
      lastDeliveredAt,
    }
    expect(describeWebhook(working, NOW)).toBe(
      'Told of workflow runs · Last took a message 1 hour ago',
    )
  })

  it('says it is off before anything else about it', () => {
    const off = {
      ...WEBHOOK,
      lastDeliveredAt: '2026-01-01T01:00:00.000Z',
      turnedOffAt: '2026-01-01T10:00:00.000Z',
    }
    expect(describeWebhook(off, NOW)).toContain('Turned off 2 hours ago')
  })
})

describe('what became of a message', () => {
  const problem = 'It answered 500.'

  it.each<[string, Partial<DeliveryView>]>([
    ['Being sent', {}],
    ['Delivered', { state: DeliveryState.Delivered, attempts: 1 }],
    [
      'Delivered after 3 tries',
      { state: DeliveryState.Delivered, attempts: 3 },
    ],
    [
      'Not taken after 1 try, and will be sent again. It answered 500.',
      { attempts: 1, problem },
    ],
    [
      'Given up after 8 tries. It answered 500.',
      { state: DeliveryState.Failed, attempts: 8, problem },
    ],
  ])('is told as: %s', (text, changes) => {
    expect(describeDelivery({ ...DELIVERY, ...changes })).toBe(text)
  })
})
