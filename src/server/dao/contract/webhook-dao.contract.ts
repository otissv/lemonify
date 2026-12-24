import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  DeliveryState,
  TEST_EVENT,
  WebhookEvent,
} from '@/features/webhooks/webhook'

import type { NewDelivery, WebhookDao, WebhookRecord } from '../webhook-dao.ts'

export type WebhookDaoFixture = {
  dao: WebhookDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const MOST = 3
const T0 = '2026-01-01T00:00:00.000Z'
const T1 = '2026-01-01T00:01:00.000Z'
const T2 = '2026-01-01T00:02:00.000Z'
const T3 = '2026-01-01T00:03:00.000Z'
const NEWEST = { limit: 10, descending: true }

export function webhook(
  id: string,
  overrides: Partial<WebhookRecord> = {},
): WebhookRecord {
  return {
    id,
    ownerId: 'ann',
    url: `https://app.example/${id}`,
    events: [WebhookEvent.JobFinished, WebhookEvent.RunFinished],
    sealedSecret: `sealed-${id}`,
    createdAt: T0,
    lastDeliveredAt: null,
    turnedOffAt: null,
    ...overrides,
  }
}

function delivery(
  id: string,
  overrides: Partial<NewDelivery> = {},
): NewDelivery {
  return {
    id,
    webhookId: 'a',
    type: TEST_EVENT,
    subjectId: null,
    body: `{"id":"${id}"}`,
    createdAt: T0,
    ...overrides,
  }
}

function claim(now: string, except: string[] = [], limit = 10) {
  return { now, except, limit, leaseUntil: T3 }
}

/** Every WebhookDao implementation must pass these. */
export function webhookDaoContract(
  implementation: string,
  create: () => Promise<WebhookDaoFixture>,
): void {
  describe(`WebhookDao contract: ${implementation}`, () => {
    let fixture: WebhookDaoFixture
    let dao: WebhookDao

    beforeEach(async () => {
      fixture = await create()
      dao = fixture.dao
      await fixture.seedUser('ann')
      await fixture.seedUser('bob')
    })

    afterEach(() => fixture.close())

    async function claimed(...asked: Parameters<typeof claim>) {
      const due = await dao.claimDue(claim(...asked))
      return due.map(({ id }) => id).sort()
    }

    it('keeps a webhook for its owner, newest first', async () => {
      const older = webhook('a')
      const newer = webhook('b', {
        createdAt: T1,
        events: [WebhookEvent.RunFinished],
      })
      expect(await dao.insert(older, MOST)).toBe(true)
      await dao.insert(newer, MOST)
      await dao.insert(webhook('c', { ownerId: 'bob' }), MOST)
      expect(await dao.listByOwner('ann')).toEqual([newer, older])
      expect(await dao.find('ann', 'a')).toEqual(older)
      expect(await dao.find('bob', 'a')).toBeNull()
    })

    it('stores no more than the most one person may have, however many are made at once', async () => {
      const stored = await Promise.all(
        ['1', '2', '3', '4', '5'].map((id) => dao.insert(webhook(id), MOST)),
      )
      expect(stored.filter(Boolean)).toHaveLength(MOST)
      expect(await dao.listByOwner('ann')).toHaveLength(MOST)
    })

    it('deletes one with its messages, for its owner only', async () => {
      await dao.insert(webhook('a'), MOST)
      await dao.addDelivery(delivery('1'))
      expect(await dao.delete('bob', 'a')).toBeNull()
      expect(await dao.delete('ann', 'a')).toEqual(webhook('a'))
      expect(await dao.delete('ann', 'a')).toBeNull()
      expect(await dao.listDeliveries('a', NEWEST)).toEqual([])
    })

    it('turns one off once, and on again for its owner only', async () => {
      await dao.insert(webhook('a'), MOST)
      expect(await dao.turnOff('a', T1)).toBe(true)
      expect(await dao.turnOff('a', T2)).toBe(false)
      expect(await dao.find('ann', 'a')).toMatchObject({ turnedOffAt: T1 })
      expect(await dao.turnOn('bob', 'a')).toBeNull()
      expect(await dao.turnOn('ann', 'a')).toEqual(webhook('a'))
    })

    it('gives a page of a webhook’s messages', async () => {
      await dao.insert(webhook('a'), MOST)
      const first = await dao.addDelivery(delivery('1'))
      const second = await dao.addDelivery(delivery('2', { createdAt: T1 }))
      expect(first).toEqual({
        ...delivery('1'),
        state: DeliveryState.Waiting,
        attempts: 0,
        nextAttemptAt: T0,
        problem: null,
        finishedAt: null,
      })
      expect(await dao.listDeliveries('a', NEWEST)).toEqual([second, first])
      expect(
        await dao.listDeliveries('a', { limit: 1, descending: false }),
      ).toEqual([first])
    })

    it('gives what is due, the longest due of each webhook, with where it goes', async () => {
      await dao.insert(webhook('a'), MOST)
      await dao.insert(webhook('b'), MOST)
      await dao.addDelivery(delivery('late', { createdAt: T1 }))
      await dao.addDelivery(delivery('first'))
      await dao.addDelivery(delivery('other', { webhookId: 'b' }))
      const due = await dao.claimDue(claim(T1))
      expect(due.map(({ id }) => id).sort()).toEqual(['first', 'other'])
      expect(due.find(({ id }) => id === 'first')).toEqual({
        id: 'first',
        type: TEST_EVENT,
        body: '{"id":"first"}',
        attempts: 1,
        createdAt: T0,
        webhook: expect.objectContaining({
          id: 'a',
          ownerId: 'ann',
          url: 'https://app.example/a',
          sealedSecret: 'sealed-a',
          lastDeliveredAt: null,
        }),
      })
    })

    it('passes over what is not due, is being sent, or is for a webhook that is off', async () => {
      await dao.insert(webhook('a'), MOST)
      await dao.insert(webhook('b'), MOST)
      await dao.addDelivery(delivery('1', { createdAt: T1 }))
      await dao.addDelivery(delivery('2', { webhookId: 'b' }))
      expect(await claimed(T0, ['b'])).toEqual([])
      await dao.turnOff('b', T0)
      expect(await claimed(T0)).toEqual([])
      expect(await claimed(T1)).toEqual(['1'])
      await dao.turnOn('ann', 'b')
      expect(await claimed(T1)).toEqual(['2'])
    })

    it('gives each message to one of two servers that ask at once, and again when that one is not heard of', async () => {
      await dao.insert(webhook('a'), MOST)
      await dao.addDelivery(delivery('1'))
      const both = await Promise.all([claimed(T1), claimed(T1)])
      expect(both.flat()).toEqual(['1'])
      expect(await claimed(T2)).toEqual([])
      const [again] = await dao.claimDue(claim(T3))
      expect(again).toMatchObject({ id: '1', attempts: 2 })
    })

    it('gives no more than was asked for', async () => {
      await dao.insert(webhook('a'), MOST)
      await dao.insert(webhook('b'), MOST)
      await dao.addDelivery(delivery('1'))
      await dao.addDelivery(delivery('2', { webhookId: 'b' }))
      expect(await claimed(T1, [], 1)).toHaveLength(1)
    })

    it('says a message was taken, and when its webhook last took one', async () => {
      await dao.insert(webhook('a'), MOST)
      await dao.addDelivery(delivery('1'))
      await dao.claimDue(claim(T1))
      await dao.markDelivered('1', T1)
      expect(await dao.listDeliveries('a', NEWEST)).toMatchObject([
        {
          state: DeliveryState.Delivered,
          attempts: 1,
          nextAttemptAt: null,
          finishedAt: T1,
        },
      ])
      expect(await dao.find('ann', 'a')).toMatchObject({ lastDeliveredAt: T1 })
      expect(await claimed(T3)).toEqual([])
    })

    it('says a message was not taken and when it is sent again, and then given up', async () => {
      await dao.insert(webhook('a'), MOST)
      await dao.addDelivery(delivery('1'))
      const problem = 'It answered 500.'
      await dao.claimDue(claim(T0))
      await dao.markFailed('1', { problem, nextAttemptAt: T2, now: T1 })
      expect(await dao.listDeliveries('a', NEWEST)).toMatchObject([
        {
          problem,
          state: DeliveryState.Waiting,
          nextAttemptAt: T2,
          finishedAt: null,
        },
      ])
      expect(await claimed(T1)).toEqual([])
      expect(await claimed(T2)).toEqual(['1'])
      await dao.markFailed('1', { problem, nextAttemptAt: null, now: T3 })
      expect(await dao.listDeliveries('a', NEWEST)).toMatchObject([
        { state: DeliveryState.Failed, attempts: 2, finishedAt: T3 },
      ])
      expect(await claimed(T3)).toEqual([])
    })

    it('deletes old messages', async () => {
      await dao.insert(webhook('a'), MOST)
      await dao.addDelivery(delivery('1'))
      await dao.addDelivery(delivery('2', { createdAt: T2 }))
      expect(await dao.deleteDeliveriesBefore(T1)).toBe(1)
      expect(await dao.listDeliveries('a', NEWEST)).toHaveLength(1)
    })
  })
}
