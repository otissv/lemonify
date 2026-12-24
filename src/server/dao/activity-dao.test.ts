// @vitest-environment node
import { createTestDatabase } from '../testing/test-database.ts'
import { activityDaoContract } from './contract/activity-dao.contract.ts'
import { MemoryActivityDao } from './memory/activity-dao.ts'
import { PostgresActivityDao } from './postgres/activity-dao.ts'

activityDaoContract('memory', async () => ({
  dao: new MemoryActivityDao(),
  close: async () => {},
}))

activityDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return { dao: new PostgresActivityDao(database), close }
})
