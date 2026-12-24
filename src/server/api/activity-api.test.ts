// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import type { ActivityView } from '@/features/activity/activity'
import { KeyAccess } from '@/features/api-keys/api-key'
import { REQUEST_ID_HEADER } from '@/features/api/endpoint'
import { apiContract } from '@/features/api/contract'
import type { Page } from '@/features/lists/list-query'

import { ApiHarness } from '../testing/api-harness.ts'

const ANN = { userId: 'ann', name: 'Ann' }
const BOB = { userId: 'bob', name: 'Bob' }

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
  for (const { userId, name } of [ANN, BOB]) {
    harness.users.add({
      id: userId,
      name,
      email: `${userId}@example.com`,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
  }
})

afterAll(() => {
  expect(harness.api.untried(apiContract.activity)).toEqual([])
})

async function activity(query = ''): Promise<Page<ActivityView>> {
  const response = await harness.send('GET', `/activity${query}`)
  expect(response.status).toBe(200)
  return response.json()
}

describe('the activity of an account', () => {
  it('says what was done on the website, in which request, newest first', async () => {
    const made = await harness.send('POST', '/api-keys', {
      name: 'Script',
      access: 'read',
    })
    const { id } = await made.json()
    await harness.send('DELETE', `/api-keys/${id}`)
    const { items } = await activity('?sort=oldest')
    const key = { id, name: 'Script', access: 'read' }
    expect(items.map(({ event }) => event)).toEqual([
      { action: 'api-key-made', ...key },
      { action: 'api-key-cancelled', ...key },
    ])
    expect(items[0]).toMatchObject({
      through: 'website',
      by: null,
      requestId: made.headers.get(REQUEST_ID_HEADER),
    })
  })

  it('names the API key many images were deleted with', async () => {
    await harness.addImage('one')
    await harness.addImage('two')
    const { id, token } = await harness.apiKeys.create(ANN, {
      name: 'Cleaner',
      access: KeyAccess.Full,
    })
    const response = await harness.send(
      'POST',
      '/images/delete',
      { ids: ['one', 'two'] },
      { Authorization: `Bearer ${token}` },
    )
    expect(response.status).toBe(200)
    expect((await activity('?limit=1')).items[0]).toMatchObject({
      event: { action: 'deleted', kind: 'image', count: 2 },
      through: 'api-key',
      by: { id, name: 'Cleaner' },
    })
  })

  it('is the person’s own, for no key to read', async () => {
    const { token } = await harness.apiKeys.create(ANN, {
      name: 'Script',
      access: KeyAccess.Full,
    })
    const refused = await harness.send('GET', '/activity', undefined, {
      Authorization: `Bearer ${token}`,
    })
    expect(refused.status).toBe(403)
    harness.actor = BOB
    expect((await activity()).items).toEqual([])
  })

  it('refuses an order and a cursor it does not know', async () => {
    const order = await harness.send('GET', '/activity?sort=size')
    expect(order.status).toBe(422)
    const cursor = await harness.send('GET', '/activity?after=nope')
    expect(await cursor.json()).toMatchObject({ code: 'invalid_cursor' })
  })
})
