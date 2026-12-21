import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { captionDaoContract } from './contract/caption-dao.contract'
import { MemoryCaptionDao } from './memory/caption-dao'
import { MemorySourceDao } from './memory/source-dao'
import { MemoryStore } from './memory/store'
import { PostgresCaptionDao } from './postgres/caption-dao'
import { PostgresSourceDao } from './postgres/source-dao'

captionDaoContract('memory', async () => {
  const store = new MemoryStore()
  return {
    captions: new MemoryCaptionDao(store),
    sources: new MemorySourceDao(store),
    seedUser: async () => {},
    close: async () => {},
  }
})

captionDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    captions: new PostgresCaptionDao(database),
    sources: new PostgresSourceDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
