// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { DeliveryState, TEST_EVENT } from '@/features/webhooks/webhook'

import { webhook } from '../dao/contract/webhook-dao.contract.ts'
import { MemoryWebhookDao } from '../dao/memory/webhook-dao.ts'
import type { DeliveryRecord, WebhookRecord } from '../dao/webhook-dao.ts'
import { MemoryLogger } from '../http/logger.ts'
import {
  FakeWebhookPost,
  FixedClock,
  RecordingPublisher,
} from '../testing/fakes.ts'
import {
  RETRY_AFTER_MS,
  SENT_AT_ONCE,
  WebhookDeliverer,
} from './webhook-deliverer.ts'
import type { PostOutcome } from './webhook-post.ts'
import {
  SecretBox,
  createWebhookSecret,
  signatureOf,
} from './webhook-secret.ts'

const T0 = '2026-01-01T00:00:00.000Z'
const TAKEN: PostOutcome = { status: 200, problem: null }
const BROKEN: PostOutcome = { status: 500, problem: 'It answered 500.' }
const DAY_MS = 86_400_000

const box = new SecretBox(new Uint8Array(32).fill(7))
const secret = createWebhookSecret()

let dao: MemoryWebhookDao
let post: FakeWebhookPost
let clock: FixedClock
let changes: RecordingPublisher
let logger: MemoryLogger
let deliverer: WebhookDeliverer

beforeEach(() => {
  dao = new MemoryWebhookDao()
  post = new FakeWebhookPost()
  clock = new FixedClock(T0)
  changes = new RecordingPublisher()
  logger = new MemoryLogger()
  deliverer = new WebhookDeliverer({
    webhooks: dao,
    post,
    secrets: box,
    clock,
    changes,
    logger,
  })
})

async function addWebhook(id = 'hook', overrides: Partial<WebhookRecord> = {}) {
  const sealedSecret = box.seal(secret, id)
  await dao.insert(webhook(id, { sealedSecret, ...overrides }), 100)
}

async function addMessage(id: string, webhookId = 'hook') {
  await dao.addDelivery({
    id,
    webhookId,
    type: TEST_EVENT,
    subjectId: null,
    body: `{"message":"${id}"}`,
    createdAt: clock.now().toISOString(),
  })
}

async function sendAll() {
  await deliverer.sendDue()
  await deliverer.settled()
}

async function messages(webhookId = 'hook'): Promise<DeliveryRecord[]> {
  return dao.listDeliveries(webhookId, { limit: 100, descending: false })
}

describe('sending', () => {
  it('sends the kept text with its id, the time and a signature the app can check', async () => {
    await addWebhook()
    await addMessage('m1')
    await sendAll()
    const timestamp = Date.parse(T0) / 1000
    const body = '{"message":"m1"}'
    expect(post.sent).toEqual([
      {
        url: 'https://app.example/hook',
        body,
        headers: {
          'webhook-id': 'm1',
          'webhook-timestamp': String(timestamp),
          'webhook-signature': signatureOf(secret, {
            id: 'm1',
            timestamp,
            body,
          }),
        },
      },
    ])
    expect(await messages()).toMatchObject([
      { state: DeliveryState.Delivered, attempts: 1, problem: null },
    ])
    expect(await dao.find('ann', 'hook')).toMatchObject({ lastDeliveredAt: T0 })
    expect(changes.eventsFor('ann')).toEqual([{ type: 'webhooks.changed' }])
  })

  it('sends a webhook one message at a time, while others go on', async () => {
    await addWebhook('slow')
    await addWebhook('other')
    await addMessage('s1', 'slow')
    await addMessage('s2', 'slow')
    const answer = post.hold()
    await deliverer.sendDue()
    await addMessage('o1', 'other')
    await deliverer.sendDue()
    expect(post.sent.map(({ headers }) => headers['webhook-id'])).toEqual([
      's1',
      'o1',
    ])
    answer()
    await deliverer.settled()
    await sendAll()
    expect(post.sent.at(-1)?.headers['webhook-id']).toBe('s2')
  })

  it('sends no more than so many at once', async () => {
    for (let n = 0; n <= SENT_AT_ONCE; n += 1) {
      await addWebhook(`hook-${n}`)
      await addMessage(`m-${n}`, `hook-${n}`)
    }
    const answer = post.hold()
    await deliverer.sendDue()
    await deliverer.sendDue()
    expect(post.sent).toHaveLength(SENT_AT_ONCE)
    answer()
    await deliverer.settled()
    await sendAll()
    expect(post.sent).toHaveLength(SENT_AT_ONCE + 1)
  })
})

describe('a message that is not taken', () => {
  it('is sent again after longer and longer, with the same id and text', async () => {
    await addWebhook()
    await addMessage('m1')
    post.answer = BROKEN
    await sendAll()
    for (const wait of RETRY_AFTER_MS) {
      const count = post.sent.length
      clock.advance(wait - 1)
      await sendAll()
      expect(post.sent).toHaveLength(count)
      clock.advance(1)
      await sendAll()
      expect(post.sent).toHaveLength(count + 1)
    }
    const ids = post.sent.map(({ headers }) => headers['webhook-id'])
    expect(new Set(ids)).toEqual(new Set(['m1']))
    expect(new Set(post.sent.map(({ body }) => body)).size).toBe(1)
    expect(await messages()).toMatchObject([
      {
        state: DeliveryState.Failed,
        attempts: RETRY_AFTER_MS.length + 1,
        problem: 'It answered 500.',
        nextAttemptAt: null,
      },
    ])
  })

  it('is taken the next time, and says no problem then', async () => {
    await addWebhook()
    await addMessage('m1')
    post.answer = BROKEN
    await sendAll()
    expect(await messages()).toMatchObject([
      { state: DeliveryState.Waiting, problem: 'It answered 500.' },
    ])
    post.answer = TAKEN
    clock.advance(RETRY_AFTER_MS[0])
    await sendAll()
    expect(await messages()).toMatchObject([
      { state: DeliveryState.Delivered, attempts: 2, problem: null },
    ])
  })

  async function giveUpOn() {
    post.answer = BROKEN
    await sendAll()
    for (const wait of RETRY_AFTER_MS) {
      clock.advance(wait)
      await sendAll()
    }
  }

  it('turns the webhook off when it is given up and nothing was taken meanwhile', async () => {
    await addWebhook()
    await addMessage('m1')
    await giveUpOn()
    const turnedOffAt = clock.now().toISOString()
    expect(await dao.find('ann', 'hook')).toMatchObject({ turnedOffAt })
  })

  it('leaves the webhook on when another message was taken meanwhile', async () => {
    const lastDeliveredAt = new Date(Date.parse(T0) + DAY_MS).toISOString()
    await addWebhook('hook', { lastDeliveredAt })
    await addMessage('m1')
    await giveUpOn()
    expect(await dao.find('ann', 'hook')).toMatchObject({ turnedOffAt: null })
  })

  it('is given up at once when the app says it is gone, and turns the webhook off', async () => {
    await addWebhook()
    await addMessage('m1')
    post.answer = { status: 410, problem: 'It answered 410.' }
    await sendAll()
    expect(await messages()).toMatchObject([
      { state: DeliveryState.Failed, attempts: 1 },
    ])
    expect(await dao.find('ann', 'hook')).toMatchObject({ turnedOffAt: T0 })
  })

  it('is never sent unsigned: a secret that cannot be read turns the webhook off', async () => {
    await addWebhook('hook', { sealedSecret: box.seal(secret, 'another') })
    await addMessage('m1')
    await sendAll()
    expect(post.sent).toEqual([])
    expect(await messages()).toMatchObject([
      {
        state: DeliveryState.Failed,
        problem: expect.stringContaining('secret'),
      },
    ])
    expect(await dao.find('ann', 'hook')).toMatchObject({ turnedOffAt: T0 })
    expect(logger.lines).toHaveLength(1)
    expect(JSON.stringify(logger.lines)).not.toContain(secret)
  })
})

describe('stopping', () => {
  it('sends by itself once started, and waits for what is being sent when stopped', async () => {
    await addWebhook()
    await addMessage('m1')
    const answer = post.hold()
    deliverer.start()
    await expect.poll(() => post.sent.length).toBe(1)
    let isStopped = false
    const stopping = deliverer.stop().then(() => {
      isStopped = true
    })
    await new Promise((done) => setTimeout(done, 10))
    expect(isStopped).toBe(false)
    answer()
    await stopping
    expect(await messages()).toMatchObject([{ state: DeliveryState.Delivered }])
    await addMessage('m2')
    await new Promise((done) => setTimeout(done, 10))
    expect(post.sent).toHaveLength(1)
  })

  it('goes on to the next message of a webhook as soon as one is taken', async () => {
    await addWebhook()
    for (const id of ['m1', 'm2', 'm3']) await addMessage(id)
    deliverer.start()
    await expect.poll(() => post.sent.length).toBe(3)
    await deliverer.stop()
  })
})

it('logs a result that could not be kept, and leaves the message to be sent again', async () => {
  await addWebhook()
  await addMessage('m1')
  dao.markDelivered = async () => {
    throw new Error('The database is gone.')
  }
  await sendAll()
  expect(logger.lines).toMatchObject([{ level: 'error' }])
  expect(await messages()).toMatchObject([{ state: DeliveryState.Waiting }])
})
