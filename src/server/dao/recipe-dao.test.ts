import { createTestDatabase, insertTestUser } from '../testing/test-database'
import { recipeDaoContract } from './contract/recipe-dao.contract'
import { MemoryLutDao } from './memory/lut-dao'
import { MemoryRecipeDao } from './memory/recipe-dao'
import { MemoryStore } from './memory/store'
import { seedStandardLuts } from './memory/standard-luts'
import { PostgresLutDao } from './postgres/lut-dao'
import { PostgresRecipeDao } from './postgres/recipe-dao'

recipeDaoContract('memory', async () => {
  const store = new MemoryStore()
  seedStandardLuts(store)
  return {
    recipes: new MemoryRecipeDao(store),
    luts: new MemoryLutDao(store),
    seedUser: async () => {},
    close: async () => {},
  }
})

recipeDaoContract('postgres', async () => {
  const { database, close } = await createTestDatabase()
  return {
    recipes: new PostgresRecipeDao(database),
    luts: new PostgresLutDao(database),
    seedUser: (id) => insertTestUser(database, id),
    close,
  }
})
