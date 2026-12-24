// @vitest-environment node
import { createTestDatabase } from '../testing/test-database.ts'
import { alertStateDaoContract } from './contract/alert-state-dao.contract.ts'
import { MemoryAlertStateDao } from './memory/alert-state-dao.ts'
import { PostgresAlertStateDao } from './postgres/alert-state-dao.ts'

alertStateDaoContract('memory', async () => ({
  dao: new MemoryAlertStateDao(),
  close: async () => {},
}))

alertStateDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return { dao: new PostgresAlertStateDao(database), close }
})
