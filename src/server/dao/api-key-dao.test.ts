import { describe, expect, it } from 'vitest'

import { KeyAccess } from '@/features/api-keys/api-key'

import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { apiKeyDaoContract } from './contract/api-key-dao.contract'
import { MemoryApiKeyDao } from './memory/api-key-dao'
import { PostgresApiKeyDao } from './postgres/api-key-dao'

apiKeyDaoContract('memory', async () => ({
  dao: new MemoryApiKeyDao(),
  seedUser: async () => {},
  close: async () => {},
}))

apiKeyDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    dao: new PostgresApiKeyDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})

describe('the Postgres ApiKeyDao', () => {
  it('removes a User’s keys when the User is deleted', async () => {
    const { database, close } = await createTestDatabase()
    await insertTestUser(database, 'ann')
    const dao = new PostgresApiKeyDao(database)
    await dao.insert(
      {
        id: '1',
        ownerId: 'ann',
        name: 'Script',
        access: KeyAccess.Read,
        tokenHash: 'hash-1',
        start: 'lemonify_abcd',
        createdAt: '2026-01-01T00:00:00.000Z',
        lastUsedAt: null,
      },
      1,
    )
    await database('user').where({ id: 'ann' }).delete()
    expect(await dao.findByHash('hash-1')).toBeNull()
    await close()
  })
})
