// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { DeliveryState, WebhookEvent } from '@/features/webhooks/webhook'

import { MemoryWebhookDao } from '../dao/memory/webhook-dao.ts'
import type { Actor } from '../domain/actor.ts'
import {
  ConflictError,
  LimitError,
  NotFoundError,
  ValidationError,
} from '../errors.ts'
import {
  FakeWebhookPost,
  FixedClock,
  RecordingActivity,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes.ts'
import { SecretBox } from '../webhooks/webhook-secret.ts'
import { MOST_WEBHOOKS, WebhookService } from './webhook-service.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const T0 = '2026-01-01T00:00:00.000Z'
const DAY_MS = 86_400_000
const URL_WITH_KEY = 'https://app.example/hooks?key=abc'
const ASKED = { url: URL_WITH_KEY, events: [WebhookEvent.JobFinished] }

let webhooks: MemoryWebhookDao
let post: FakeWebhookPost
let clock: FixedClock
let changes: RecordingPublisher
let activity: RecordingActivity
let service: WebhookService
const secrets = new SecretBox(new Uint8Array(32).fill(1))

beforeEach(() => {
  webhooks = new MemoryWebhookDao()
  post = new FakeWebhookPost()
  clock = new FixedClock(T0)
  changes = new RecordingPublisher()
  activity = new RecordingActivity()
  service = new WebhookService({
    webhooks,
    post,
    secrets,
    clock,
    ids: new SequenceIds('hook'),
    changes,
    activity,
  })
})

describe('making a webhook', () => {
  it('gives what its messages are signed with once, and keeps it sealed', async () => {
    const { secret, ...view } = await service.create(ANN, ASKED)
    expect(view).toEqual({
      id: 'hook-1',
      ...ASKED,
      createdAt: T0,
      lastDeliveredAt: null,
      turnedOffAt: null,
    })
    expect(await service.list(ANN)).toEqual([view])
    const kept = await webhooks.find('ann', 'hook-1')
    expect(JSON.stringify(kept)).not.toContain(secret)
    expect(secrets.open(kept?.sealedSecret ?? '', 'hook-1')).toBe(secret)
  })

  it('tells the tabs, and keeps in the activity where it goes but not the rest of its address, which may hold a key', async () => {
    await service.create(ANN, ASKED)
    expect(changes.eventsFor('ann')).toEqual([{ type: 'webhooks.changed' }])
    expect(activity.recorded).toEqual([
      {
        userId: 'ann',
        event: { action: 'webhook-made', id: 'hook-1', name: 'app.example' },
      },
    ])
  })

  it('refuses an address that cannot be sent to, and says which field is wrong', async () => {
    post.problem = 'Its address is not on the public internet.'
    const refused = service.create(ANN, ASKED)
    await expect(refused).rejects.toBeInstanceOf(ValidationError)
    await expect(refused).rejects.toMatchObject({
      message: post.problem,
      field: 'url',
    })
    expect(await service.list(ANN)).toEqual([])
  })

  it.each([
    ['no https', { ...ASKED, url: 'http://app.example/' }],
    ['nothing to be told', { ...ASKED, events: [] }],
    ['something unknown', { ...ASKED, events: ['document.made'] }],
  ])('refuses %s', async (_what, input) => {
    await expect(service.create(ANN, input)).rejects.toBeInstanceOf(
      ValidationError,
    )
  })

  it('refuses one more than a person may have', async () => {
    for (let n = 0; n < MOST_WEBHOOKS; n += 1) await service.create(ANN, ASKED)
    await expect(service.create(ANN, ASKED)).rejects.toBeInstanceOf(LimitError)
    await expect(service.create(BOB, ASKED)).resolves.toBeDefined()
  })
})

describe('removing a webhook', () => {
  it('is for its owner, tells the tabs and is remembered', async () => {
    await service.create(ANN, ASKED)
    await expect(service.remove(BOB, 'hook-1')).rejects.toBeInstanceOf(
      NotFoundError,
    )
    changes.clear()
    await service.remove(ANN, 'hook-1')
    expect(await service.list(ANN)).toEqual([])
    expect(changes.eventsFor('ann')).toEqual([{ type: 'webhooks.changed' }])
    expect(activity.recorded.at(-1)?.event).toEqual({
      action: 'webhook-removed',
      id: 'hook-1',
      name: 'app.example',
    })
  })
})

describe('trying a webhook', () => {
  it('queues a message for it that names it', async () => {
    await service.create(ANN, ASKED)
    const delivery = await service.test(ANN, 'hook-1')
    expect(delivery).toEqual({
      id: 'hook-2',
      type: 'webhook.test',
      subjectId: null,
      state: DeliveryState.Waiting,
      attempts: 0,
      createdAt: T0,
      nextAttemptAt: T0,
      problem: null,
      finishedAt: null,
    })
    const page = await service.deliveries(ANN, 'hook-1')
    expect(page.items).toEqual([delivery])
  })

  it('is refused while it is turned off, until it is turned on', async () => {
    await service.create(ANN, ASKED)
    await webhooks.turnOff('hook-1', T0)
    await expect(service.test(ANN, 'hook-1')).rejects.toBeInstanceOf(
      ConflictError,
    )
    changes.clear()
    expect(await service.turnOn(ANN, 'hook-1')).toMatchObject({
      turnedOffAt: null,
    })
    expect(changes.eventsFor('ann')).toEqual([{ type: 'webhooks.changed' }])
    await expect(service.test(ANN, 'hook-1')).resolves.toBeDefined()
  })
})

it('keeps another person’s webhooks to themselves', async () => {
  await service.create(ANN, ASKED)
  const asked = [
    service.test(BOB, 'hook-1'),
    service.turnOn(BOB, 'hook-1'),
    service.deliveries(BOB, 'hook-1'),
  ]
  for (const one of asked) {
    await expect(one).rejects.toBeInstanceOf(NotFoundError)
  }
})

it('lists messages a page at a time, newest first', async () => {
  await service.create(ANN, ASKED)
  for (let n = 0; n < 3; n += 1) {
    clock.advance(1000)
    await service.test(ANN, 'hook-1')
  }
  const first = await service.deliveries(ANN, 'hook-1', { limit: 2 })
  expect(first.items.map(({ id }) => id)).toEqual(['hook-4', 'hook-3'])
  const after = first.next ?? undefined
  const second = await service.deliveries(ANN, 'hook-1', { limit: 2, after })
  expect(second.items.map(({ id }) => id)).toEqual(['hook-2'])
  await expect(
    service.deliveries(ANN, 'hook-1', { sort: 'name' }),
  ).rejects.toBeInstanceOf(ValidationError)
})

it('forgets messages older than they are kept', async () => {
  await service.create(ANN, ASKED)
  await service.test(ANN, 'hook-1')
  clock.advance(2 * DAY_MS)
  await service.test(ANN, 'hook-1')
  expect(await service.sweep(1)).toBe(1)
  expect((await service.deliveries(ANN, 'hook-1')).items).toHaveLength(1)
})
