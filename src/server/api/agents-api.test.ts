// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { KeyAccess } from '@/features/api-keys/api-key'
import { apiContract } from '@/features/api/contract'

import type { Actor } from '../domain/actor.ts'
import { ApiHarness } from '../testing/api-harness.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const HELPER = 'https://agent.example/client.json'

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
  expect(harness.api.untried(apiContract.agents)).toEqual([])
})

const approve = () =>
  harness.agents.approve(ANN, { address: HELPER, access: KeyAccess.Read })

describe('the agents a person approved', () => {
  it('are listed and removed', async () => {
    const agent = await approve()
    const listed = await harness.send('GET', '/agents')
    expect(await listed.json()).toEqual([agent])
    const removed = await harness.send('DELETE', `/agents/${agent.id}`)
    expect(removed.status).toBe(204)
    expect(await (await harness.send('GET', '/agents')).json()).toEqual([])
  })

  it('cannot be seen or removed with an API key', async () => {
    const { id } = await approve()
    const { token } = await harness.apiKeys.create(ANN, {
      name: 'Script',
      access: 'full',
    })
    const asKey = { Authorization: `Bearer ${token}` }
    for (const [method, path] of [
      ['GET', '/agents'],
      ['DELETE', `/agents/${id}`],
    ] as const) {
      const refused = await harness.send(method, path, undefined, asKey)
      expect(await refused.json()).toMatchObject({ code: 'person_only' })
    }
    expect(await harness.agents.list(ANN)).toHaveLength(1)
  })

  it('are each person’s own', async () => {
    const { id } = await approve()
    harness.actor = BOB
    expect(await (await harness.send('GET', '/agents')).json()).toEqual([])
    const refused = await harness.send('DELETE', `/agents/${id}`)
    expect(refused.status).toBe(404)
    expect(await refused.json()).toMatchObject({ code: 'not_found' })
  })
})
