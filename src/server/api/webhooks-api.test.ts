// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { KeyAccess } from '@/features/api-keys/api-key'
import { apiContract } from '@/features/api/contract'
import { IDEMPOTENCY_KEY_HEADER } from '@/features/api/endpoint'
import type { MadeWebhook } from '@/features/webhooks/webhook'

import { MOST_WEBHOOKS } from '../services/webhook-service.ts'
import { ApiHarness } from '../testing/api-harness.ts'

const ANN = { userId: 'ann', name: 'Ann' }
const BOB = { userId: 'bob', name: 'Bob' }
const ASKED = { url: 'https://app.example/hooks', events: ['job.finished'] }

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
})

afterAll(() => {
  expect(harness.api.untried(apiContract.webhooks)).toEqual([])
})

async function make(): Promise<MadeWebhook> {
  const response = await harness.send('POST', '/webhooks', ASKED)
  expect(response.status).toBe(201)
  return response.json()
}

async function read(address: string): Promise<unknown> {
  return (await harness.send('GET', address)).json()
}

describe('webhooks', () => {
  it('give their secret once, in an answer nothing on the way may keep', async () => {
    const response = await harness.send('POST', '/webhooks', ASKED)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const { secret, ...webhook } = await response.json()
    expect(secret).toMatch(/^whsec_/)
    expect(webhook).toMatchObject(ASKED)
    expect(await read('/webhooks')).toEqual([webhook])
  })

  it('are made once for an Idempotency-Key, and the secret is not given again', async () => {
    const send = () =>
      harness.send('POST', '/webhooks', ASKED, {
        [IDEMPOTENCY_KEY_HEADER]: 'k1',
      })
    expect((await send()).status).toBe(201)
    const again = await send()
    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ code: 'answer_not_kept' })
    expect(await read('/webhooks')).toHaveLength(1)
  })

  it('refuse an address they cannot be sent to, and more than one person may have', async () => {
    harness.webhookPost.problem = 'Its address is not on the public internet.'
    const inside = await harness.send('POST', '/webhooks', ASKED)
    expect(inside.status).toBe(422)
    expect(await inside.json()).toMatchObject({
      code: 'invalid_input',
      field: 'url',
      error: harness.webhookPost.problem,
    })
    harness.webhookPost.problem = null
    for (let count = 0; count < MOST_WEBHOOKS; count += 1) await make()
    const refused = await harness.send('POST', '/webhooks', ASKED)
    expect(refused.status).toBe(429)
    expect(await refused.json()).toMatchObject({ code: 'limit_reached' })
  })

  it('are tried, and say what was sent', async () => {
    const { id } = await make()
    const tried = await harness.send('POST', `/webhooks/${id}/test`)
    expect(tried.status).toBe(201)
    const delivery = await tried.json()
    expect(delivery).toMatchObject({ type: 'webhook.test', state: 'waiting' })
    expect(await read(`/webhooks/${id}/deliveries`)).toEqual({
      items: [delivery],
      next: null,
      previous: null,
    })
  })

  it('are turned on again before they can be tried', async () => {
    const { id } = await make()
    await harness.webhookDao.turnOff(id, '2026-01-01T00:00:00.000Z')
    const refused = await harness.send('POST', `/webhooks/${id}/test`)
    expect(refused.status).toBe(409)
    const on = await harness.send('POST', `/webhooks/${id}/turn-on`)
    expect(await on.json()).toMatchObject({ id, turnedOffAt: null })
    expect((await harness.send('POST', `/webhooks/${id}/test`)).status).toBe(
      201,
    )
  })

  it('refuse a list of messages asked for wrongly', async () => {
    const { id } = await make()
    const list = `/webhooks/${id}/deliveries`
    const unknown = await harness.send('GET', `${list}?sort=name`)
    expect(await unknown.json()).toMatchObject({ code: 'invalid_input' })
    const lost = await harness.send('GET', `${list}?after=nonsense`)
    expect(await lost.json()).toMatchObject({ code: 'invalid_cursor' })
  })

  it('are each person’s own', async () => {
    const { id } = await make()
    harness.actor = BOB
    expect(await read('/webhooks')).toEqual([])
    const asked: Array<[string, string]> = [
      ['DELETE', ''],
      ['POST', '/turn-on'],
      ['POST', '/test'],
      ['GET', '/deliveries'],
    ]
    for (const [method, what] of asked) {
      const response = await harness.send(method, `/webhooks/${id}${what}`)
      expect(response.status).toBe(404)
      expect(await response.json()).toMatchObject({ code: 'not_found' })
    }
  })

  it('cannot be seen or changed with an API key, whatever its access', async () => {
    const { id } = await make()
    harness.users.add({
      ...ANN,
      id: ANN.userId,
      email: 'ann@example.com',
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    const { token } = await harness.apiKeys.create(ANN, {
      name: 'Script',
      access: KeyAccess.Full,
    })
    const asked: Array<[string, string, unknown?]> = [
      ['GET', '/webhooks'],
      ['POST', '/webhooks', ASKED],
      ['DELETE', `/webhooks/${id}`],
      ['POST', `/webhooks/${id}/turn-on`],
      ['POST', `/webhooks/${id}/test`],
      ['GET', `/webhooks/${id}/deliveries`],
    ]
    for (const [method, address, body] of asked) {
      const response = await harness.send(method, address, body, {
        Authorization: `Bearer ${token}`,
      })
      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ code: 'person_only' })
    }
    expect(await harness.webhooks.list(ANN)).toHaveLength(1)
  })

  it('are removed with their messages', async () => {
    const { id } = await make()
    const response = await harness.send('DELETE', `/webhooks/${id}`)
    expect(response.status).toBe(204)
    expect(await read('/webhooks')).toEqual([])
  })
})
