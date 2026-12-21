import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { lutDaoContract } from './contract/lut-dao.contract'
import { MemoryDocumentDao } from './memory/document-dao'
import { MemoryLutDao } from './memory/lut-dao'
import { MemoryStore } from './memory/store'
import { seedStandardLuts } from './memory/standard-luts'
import { MemoryWorkflowDao } from './memory/workflow-dao'
import { PostgresDocumentDao } from './postgres/document-dao'
import { PostgresLutDao } from './postgres/lut-dao'
import { PostgresWorkflowDao } from './postgres/workflow-dao'

lutDaoContract('memory', async () => {
  const store = new MemoryStore()
  seedStandardLuts(store)
  return {
    luts: new MemoryLutDao(store),
    documents: new MemoryDocumentDao(store),
    workflows: new MemoryWorkflowDao(store),
    seedUser: async () => {},
    close: async () => {},
  }
})

lutDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    luts: new PostgresLutDao(database),
    documents: new PostgresDocumentDao(database),
    workflows: new PostgresWorkflowDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
