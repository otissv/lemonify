import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** The alerts about the shared queue that have started and not ended, so one of the web servers tells about each. */
export const alertsMigration: Migration = {
  name: '20261226000200-alerts',
  async up(database: Knex) {
    await database.schema.createTable('alerts', (table) => {
      table.text('key').primary()
      table.text('text').notNullable()
      table.timestamp('started_at', { useTz: true }).notNullable()
    })
  },
  async down(database: Knex) {
    await database.schema.dropTableIfExists('alerts')
  },
}
