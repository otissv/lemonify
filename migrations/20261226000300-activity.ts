import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * What was done with each person's account. The person is no reference to the
 * user table, so what was done is still known when the account is gone; each
 * row is deleted when it is as old as the settings say.
 */
export const activityMigration: Migration = {
  name: '20261226000300-activity',
  async up(database: Knex) {
    await database.schema.createTable('activity', (table) => {
      table.text('id').primary()
      table.text('owner_id').notNullable()
      table.jsonb('event').notNullable()
      table
        .text('through')
        .notNullable()
        .checkIn(['website', 'api-key', 'agent', 'command-line'])
      table.text('by_id')
      table.text('by_name')
      table.text('request_id')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.index(['owner_id', 'created_at', 'id'])
      table.index(['created_at'])
    })
  },
  async down(database: Knex) {
    await database.schema.dropTableIfExists('activity')
  },
}
