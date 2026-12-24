// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { KeyAccess } from '@/features/api-keys/api-key'

import { MemoryAgentAccessDao } from '../dao/memory/agent-access-dao.ts'
import { MemoryUserDao } from '../dao/memory/user-dao.ts'
import type { Actor } from '../domain/actor.ts'
import type { AgentToken } from '../domain/agent.ts'
import { MemoryLogger } from '../http/logger.ts'
import {
  FixedClock,
  RecordingActivity,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes.ts'
import { AgentAccessService } from './agent-access-service.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const HELPER = 'https://agent.example/client.json'
const OTHER = 'https://other.example/client.json'
const MINUTE = 60_000

let dao: MemoryAgentAccessDao
let clock: FixedClock
let changes: RecordingPublisher
let activity: RecordingActivity
let logger: MemoryLogger
let service: AgentAccessService

beforeEach(() => {
  dao = new MemoryAgentAccessDao()
  clock = new FixedClock()
  changes = new RecordingPublisher()
  activity = new RecordingActivity()
  logger = new MemoryLogger()
  const users = new MemoryUserDao()
  for (const { userId, name } of [ANN, BOB]) {
    users.add({
      id: userId,
      name,
      email: `${userId}@example.com`,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
  }
  service = new AgentAccessService({
    agents: dao,
    users,
    directory: {
      async findAgent(address) {
        if (address !== HELPER) return null
        dao.addAgent(address, 'Helper')
        return { name: 'Helper' }
      },
    },
    resource: 'http://localhost:3000/mcp',
    clock,
    ids: new SequenceIds('agent'),
    changes,
    activity,
    logger,
  })
})

const approve = (actor = ANN, access: KeyAccess = KeyAccess.Full) =>
  service.approve(actor, { address: HELPER, access })

function token(overrides: Partial<AgentToken> = {}): AgentToken {
  return {
    userId: 'ann',
    address: HELPER,
    scopes: ['read', 'write', 'offline_access'],
    issuedAt: Math.floor(clock.now().getTime() / 1000),
    ...overrides,
  }
}

describe('approving an agent before it asks', () => {
  it('keeps who it is and what it may do', async () => {
    const agent = await approve(ANN, KeyAccess.Read)
    expect(agent).toEqual({
      id: 'agent-1',
      name: 'Helper',
      address: HELPER,
      access: 'read',
      approvedAt: '2026-01-01T00:00:00.000Z',
      lastUsedAt: null,
    })
    expect(await service.list(ANN)).toEqual([agent])
    expect(await service.list(BOB)).toEqual([])
    expect(changes.eventsFor('ann')).toEqual([{ type: 'agents.changed' }])
  })

  it('changes what an approved one may do, and approves it no second time', async () => {
    await approve(ANN, KeyAccess.Read)
    await approve(ANN, KeyAccess.Full)
    expect(await service.list(ANN)).toMatchObject([
      { id: 'agent-1', access: 'full' },
    ])
  })

  it('is refused when nothing at the address says who it is', async () => {
    await expect(
      service.approve(ANN, { address: OTHER, access: 'read' }),
    ).rejects.toMatchObject({ code: 'not_found', field: 'address' })
    expect(changes.eventsFor('ann')).toEqual([])
  })

  it.each([
    [{ address: 'http://agent.example/a.json', access: 'read' }, 'address'],
    [{ address: 'nope', access: 'read' }, 'address'],
    [{ address: HELPER, access: 'admin' }, 'access'],
    [{ address: HELPER }, 'access'],
  ])('refuses %j', async (input, field) => {
    await expect(service.approve(ANN, input)).rejects.toMatchObject({
      code: 'invalid_input',
      field,
    })
  })
})

describe('what is remembered of an agent', () => {
  const agent = { id: 'agent-1', name: 'Helper', access: 'full' }

  it('is that it was approved and removed, and what it could do', async () => {
    await approve()
    await service.remove(ANN, 'agent-1')
    expect(activity.recorded).toEqual([
      { userId: 'ann', event: { action: 'agent-approved', ...agent } },
      { userId: 'ann', event: { action: 'agent-removed', ...agent } },
    ])
  })

  it('is the same when the person approved it on the website', async () => {
    await approve()
    activity.recorded.length = 0
    changes.clear()
    await service.approvedOnWebsite('ann', HELPER)
    expect(activity.recorded).toEqual([
      { userId: 'ann', event: { action: 'agent-approved', ...agent } },
    ])
    expect(changes.eventsFor('ann')).toEqual([{ type: 'agents.changed' }])
  })

  it('never makes an approval that is already kept fail', async () => {
    vi.spyOn(dao, 'find').mockRejectedValue(new Error('timeout'))
    await service.approvedOnWebsite('ann', HELPER)
    expect(changes.eventsFor('ann')).toEqual([{ type: 'agents.changed' }])
    expect(logger.lines[0]).toMatchObject({
      level: 'error',
      fields: { address: HELPER, detail: 'timeout' },
    })
  })
})

describe('who an agent acts for', () => {
  it('is the person who approved it, with what both the token and the person allow', async () => {
    await approve()
    expect(await service.holderOf(token())).toEqual({
      actor: ANN,
      agentId: 'agent-1',
      name: 'Helper',
      access: 'full',
    })
    expect(await service.holderOf(token({ scopes: ['read'] }))).toMatchObject({
      access: 'read',
    })
    await approve(ANN, KeyAccess.Read)
    expect(await service.holderOf(token())).toMatchObject({ access: 'read' })
  })

  it('is nobody for an agent that person did not approve', async () => {
    await approve()
    for (const wrong of [
      token({ userId: 'bob' }),
      token({ address: OTHER }),
      token({ scopes: ['offline_access'] }),
    ]) {
      expect(await service.holderOf(wrong)).toBeNull()
    }
  })

  it('is nobody for an account that is gone', async () => {
    await approve({ userId: 'gone', name: 'Gone' })
    expect(await service.holderOf(token({ userId: 'gone' }))).toBeNull()
  })

  it('is written down as used, at most once a minute', async () => {
    await approve()
    const lastUsed = async () => (await service.list(ANN))[0]?.lastUsedAt
    clock.advance(MINUTE)
    await service.holderOf(token())
    expect(await lastUsed()).toBe('2026-01-01T00:01:00.000Z')
    clock.advance(MINUTE / 2)
    await service.holderOf(token())
    expect(await lastUsed()).toBe('2026-01-01T00:01:00.000Z')
  })

  it('is still known when that cannot be written down', async () => {
    await approve()
    dao.markUsed = async () => {
      throw new Error('disk full')
    }
    expect(await service.holderOf(token())).toMatchObject({ actor: ANN })
    expect(logger.lines).toEqual([
      expect.objectContaining({
        level: 'warn',
        fields: { agentId: 'agent-1', detail: 'disk full' },
      }),
    ])
  })
})

describe('removing an agent', () => {
  it('cuts it off at once, and tells the open tabs', async () => {
    const { id } = await approve()
    const held = token()
    changes.clear()
    await service.remove(ANN, id)
    expect(await service.holderOf(held)).toBeNull()
    expect(await service.list(ANN)).toEqual([])
    expect(changes.eventsFor('ann')).toEqual([{ type: 'agents.changed' }])
  })

  it('leaves its old tokens refused when it is approved again', async () => {
    const { id } = await approve()
    const held = token()
    await service.remove(ANN, id)
    clock.advance(MINUTE)
    await approve()
    expect(await service.holderOf(held)).toBeNull()
    expect(await service.holderOf(token())).not.toBeNull()
  })

  it('is refused for one that is someone else’s or was never approved', async () => {
    const { id } = await approve()
    for (const [actor, wrong] of [
      [BOB, id],
      [ANN, 'agent-9'],
    ] as const) {
      await expect(service.remove(actor, wrong)).rejects.toMatchObject({
        code: 'not_found',
      })
    }
    expect(await service.holderOf(token())).not.toBeNull()
  })
})
