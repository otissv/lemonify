import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { textDaoContract } from './contract/text-dao.contract'
import { MemorySourceDao } from './memory/source-dao'
import { MemoryStore } from './memory/store'
import { MemoryTextDao } from './memory/text-dao'
import { PostgresSourceDao } from './postgres/source-dao'
import { PostgresTextDao } from './postgres/text-dao'

textDaoContract('memory', async () => {
  const store = new MemoryStore()
  return {
    texts: new MemoryTextDao(store),
    sources: new MemorySourceDao(store),
    seedUser: async () => {},
    close: async () => {},
  }
})

textDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    texts: new PostgresTextDao(database),
    sources: new PostgresSourceDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
