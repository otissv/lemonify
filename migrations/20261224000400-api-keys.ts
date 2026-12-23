import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * The API keys people made for their own apps and scripts (decision 22 of the
 * API design). Only the hash of a key is kept, with how it starts, so what is
 * read from here signs nobody in. A cancelled key's row is deleted.
 */
export const apiKeysMigration: Migration = {
  name: '20261224000400-api-keys',
  async up(database: Knex) {
    await database.schema.createTable('api_keys', (table) => {
      table.text('id').primary()
      table
        .text('owner_id')
        .notNullable()
        .references('id')
        .inTable('user')
        .onDelete('CASCADE')
      table.text('name').notNullable()
      table.text('access').notNullable().checkIn(['read', 'full'])
      table.text('token_hash').notNullable().unique()
      table.text('start').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('last_used_at', { useTz: true })
      table.index(['owner_id'])
    })
  },
  async down(database: Knex) {
    await database.schema.dropTableIfExists('api_keys')
  },
}
