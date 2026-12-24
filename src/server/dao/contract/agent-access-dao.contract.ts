import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { AgentAccessDao, NewApproval } from '../agent-access-dao.ts'

export type AgentAccessDaoFixture = {
  dao: AgentAccessDao
  seedUser(id: string): Promise<void>
  /** Makes an agent known, as Better Auth does when it first asks. */
  seedAgent(address: string, name: string): Promise<void>
  close(): Promise<void>
}

const HELPER = 'https://agent.example/client.json'
const OTHER = 'https://other.example/client.json'

function approval(
  id: string,
  overrides: Partial<NewApproval> = {},
): NewApproval {
  return {
    id,
    ownerId: 'ann',
    address: HELPER,
    scopes: ['read', 'offline_access'],
    resource: 'http://localhost:3000/mcp',
    now: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

/** Every AgentAccessDao implementation must pass these. */
export function agentAccessDaoContract(
  implementation: string,
  create: () => Promise<AgentAccessDaoFixture>,
): void {
  describe(`AgentAccessDao contract: ${implementation}`, () => {
    let fixture: AgentAccessDaoFixture
    let dao: AgentAccessDao

    beforeEach(async () => {
      fixture = await create()
      dao = fixture.dao
      await fixture.seedUser('ann')
      await fixture.seedUser('bob')
      await fixture.seedAgent(HELPER, 'Helper')
      await fixture.seedAgent(OTHER, 'Other')
    })

    afterEach(async () => {
      await fixture.close()
    })

    it('keeps an approval and finds it by its owner and address', async () => {
      const record = {
        id: '1',
        ownerId: 'ann',
        name: 'Helper',
        address: HELPER,
        scopes: ['read', 'offline_access'],
        approvedAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: null,
      }
      expect(await dao.approve(approval('1'))).toEqual(record)
      expect(await dao.find('ann', HELPER)).toEqual(record)
      expect(await dao.find('bob', HELPER)).toBeNull()
      expect(await dao.find('ann', OTHER)).toBeNull()
    })

    it('changes the scopes of an approval there is, and keeps the rest', async () => {
      await dao.approve(approval('1'))
      const changed = await dao.approve(
        approval('2', {
          scopes: ['read', 'write'],
          now: '2026-02-01T00:00:00.000Z',
        }),
      )
      expect(changed).toMatchObject({
        id: '1',
        scopes: ['read', 'write'],
        approvedAt: '2026-01-01T00:00:00.000Z',
      })
      expect(await dao.listByOwner('ann')).toEqual([changed])
    })

    it('lists only the owner’s agents, newest first', async () => {
      await dao.approve(approval('1'))
      await dao.approve(
        approval('2', { address: OTHER, now: '2026-01-02T00:00:00.000Z' }),
      )
      await dao.approve(approval('3', { ownerId: 'bob' }))
      const names: string[] = []
      for (const { name } of await dao.listByOwner('ann')) names.push(name)
      expect(names).toEqual(['Other', 'Helper'])
    })

    it('keeps when an agent was last used', async () => {
      await dao.approve(approval('1'))
      await dao.markUsed('1', '2026-02-01T00:00:00.000Z')
      expect(await dao.find('ann', HELPER)).toMatchObject({
        lastUsedAt: '2026-02-01T00:00:00.000Z',
      })
    })

    it('removes an agent for its owner only', async () => {
      await dao.approve(approval('1'))
      await dao.approve(approval('2', { ownerId: 'bob' }))
      const agent = await dao.find('ann', HELPER)
      expect(await dao.remove('bob', '1')).toBeNull()
      expect(await dao.remove('ann', '1')).toEqual(agent)
      expect(await dao.find('ann', HELPER)).toBeNull()
      expect(await dao.remove('ann', '1')).toBeNull()
      expect(await dao.find('bob', HELPER)).not.toBeNull()
    })
  })
}
