import type { Knex } from 'knex'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { DataIntegrityError } from '../errors'
import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { agentAccessDaoContract } from './contract/agent-access-dao.contract'
import { MemoryAgentAccessDao } from './memory/agent-access-dao'
import { PostgresAgentAccessDao } from './postgres/agent-access-dao'

const HELPER = 'https://agent.example/client.json'
const NOW = '2026-01-10T00:00:00.000Z'

async function insertAgent(
  database: Knex,
  address: string,
  name: string,
  updatedAt = NOW,
): Promise<void> {
  await database('oauthClient').insert({
    id: address,
    clientId: address,
    name,
    redirectUris: JSON.stringify(['https://agent.example/callback']),
    createdAt: updatedAt,
    updatedAt,
  })
}

agentAccessDaoContract('memory', async () => {
  const dao = new MemoryAgentAccessDao()
  return {
    dao,
    seedUser: async () => {},
    seedAgent: async (address, name) => dao.addAgent(address, name),
    close: async () => {},
  }
})

agentAccessDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    dao: new PostgresAgentAccessDao(database),
    seedUser: (id) => insertTestUser(database, id),
    seedAgent: (address, name) => insertAgent(database, address, name),
    close,
  }
})

describe('the Postgres AgentAccessDao', () => {
  let database: Knex
  let close: () => Promise<void>
  let dao: PostgresAgentAccessDao

  beforeEach(async () => {
    const test = await createTestDatabase()
    database = test.database
    close = test.close
    dao = new PostgresAgentAccessDao(database)
    await insertTestUser(database, 'ann')
    await insertTestUser(database, 'bob')
    await insertAgent(database, HELPER, 'Helper')
  })

  afterEach(async () => {
    await close()
  })

  const approve = (ownerId: string) =>
    dao.approve({
      id: ownerId,
      ownerId,
      address: HELPER,
      scopes: ['read'],
      resource: 'http://localhost:3000/mcp',
      now: NOW,
    })

  async function insertTokens(userId: string, expiresAt: string) {
    const row = {
      clientId: HELPER,
      userId,
      expiresAt,
      createdAt: NOW,
      scopes: JSON.stringify(['read']),
    }
    const id = `${userId}-${expiresAt}`
    await database('oauthRefreshToken').insert({ ...row, id, token: id })
    await database('oauthAccessToken').insert({
      ...row,
      id,
      token: id,
      refreshId: id,
    })
  }

  async function owners(table: string): Promise<string[]> {
    return database(table).orderBy('userId').pluck('userId')
  }

  it('removes an agent’s tokens with it, and no one else’s', async () => {
    for (const id of ['ann', 'bob']) {
      await approve(id)
      await insertTokens(id, '2026-02-01T00:00:00.000Z')
    }
    await dao.remove('ann', 'ann')
    expect(await owners('oauthRefreshToken')).toEqual(['bob'])
    expect(await owners('oauthAccessToken')).toEqual(['bob'])
  })

  it('removes a User’s agents when the User is deleted', async () => {
    await approve('ann')
    await insertTokens('ann', '2026-02-01T00:00:00.000Z')
    await database('user').where({ id: 'ann' }).delete()
    expect(await dao.find('ann', HELPER)).toBeNull()
    expect(await owners('oauthRefreshToken')).toEqual([])
  })

  it('refuses an approval whose scopes are not a list of names', async () => {
    await approve('ann')
    await database('oauthConsent').update({ scopes: JSON.stringify('read') })
    await expect(dao.find('ann', HELPER)).rejects.toThrow(DataIntegrityError)
  })

  it('sweeps tokens that ended and agents nobody approved', async () => {
    await approve('ann')
    await insertTokens('ann', '2026-01-09T00:00:00.000Z')
    await insertTokens('bob', '2026-02-01T00:00:00.000Z')
    await insertAgent(
      database,
      'https://old.example/a.json',
      'Old',
      '2026-01-01',
    )
    await insertAgent(database, 'https://new.example/a.json', 'New')
    expect(await dao.sweep(NOW, '2026-01-09T00:00:00.000Z')).toBe(3)
    expect(await owners('oauthRefreshToken')).toEqual(['bob'])
    expect(await database('oauthClient').orderBy('name').pluck('name')).toEqual(
      ['Helper', 'New'],
    )
  })
})
