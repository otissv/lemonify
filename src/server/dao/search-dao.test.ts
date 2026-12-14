import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { searchDaoContract } from './contract/search-dao.contract'
import { MemorySearchDao } from './memory/search-dao'
import { MemorySourceDao } from './memory/source-dao'
import { MemoryStore } from './memory/store'
import { PostgresSearchDao } from './postgres/search-dao'
import { PostgresSourceDao } from './postgres/source-dao'

searchDaoContract('memory', async () => {
  const store = new MemoryStore()
  return {
    search: new MemorySearchDao(store),
    sources: new MemorySourceDao(store),
    seedUser: async () => {},
    close: async () => {},
  }
})

searchDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    search: new PostgresSearchDao(database),
    sources: new PostgresSourceDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
