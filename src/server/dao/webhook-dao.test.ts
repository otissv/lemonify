// @vitest-environment node
import { createTestDatabase, insertTestUser } from '../testing/test-database.ts'
import { webhookDaoContract } from './contract/webhook-dao.contract.ts'
import { MemoryWebhookDao } from './memory/webhook-dao.ts'
import { PostgresWebhookDao } from './postgres/webhook-dao.ts'

webhookDaoContract('memory', async () => ({
  dao: new MemoryWebhookDao(),
  seedUser: async () => {},
  close: async () => {},
}))

webhookDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    dao: new PostgresWebhookDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
