import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { documentStrokesContract } from './contract/document-strokes.contract'
import { MemoryDocumentDao } from './memory/document-dao'
import { MemoryStore } from './memory/store'
import { PostgresDocumentDao } from './postgres/document-dao'

documentStrokesContract('memory', async () => ({
  documents: new MemoryDocumentDao(new MemoryStore()),
  seedUser: async () => {},
  close: async () => {},
}))

documentStrokesContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    documents: new PostgresDocumentDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
