import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { idempotencyDaoContract } from './contract/idempotency-dao.contract'
import { MemoryIdempotencyDao } from './memory/idempotency-dao'
import { PostgresIdempotencyDao } from './postgres/idempotency-dao'

idempotencyDaoContract('memory', async () => ({
  dao: new MemoryIdempotencyDao(),
  seedUser: async () => {},
  close: async () => {},
}))

idempotencyDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    dao: new PostgresIdempotencyDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
