import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** The database's own id, in one row that is made here, which its bucket is marked with. */
export const databaseIdentityMigration: Migration = {
  name: '20261223000100-database-identity',
  async up(database: Knex) {
    await database.schema.createTable('database_identity', (table) => {
      table.boolean('only_row').primary().defaultTo(true)
      table.uuid('id').notNullable().defaultTo(database.fn.uuid())
      table.check('only_row', [], 'database_identity_only_row')
    })
    await database('database_identity').insert({ only_row: true })
  },
  async down(database: Knex) {
    await database.schema.dropTableIfExists('database_identity')
  },
}
