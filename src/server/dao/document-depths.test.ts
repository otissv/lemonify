import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { documentDepthsContract } from './contract/document-depths.contract'
import { MemoryDocumentDao } from './memory/document-dao'
import { MemoryStore } from './memory/store'
import { PostgresDocumentDao } from './postgres/document-dao'

documentDepthsContract('memory', async () => ({
  documents: new MemoryDocumentDao(new MemoryStore()),
  seedUser: async () => {},
  close: async () => {},
}))

documentDepthsContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    documents: new PostgresDocumentDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
