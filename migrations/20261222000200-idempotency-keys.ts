import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * The Idempotency-Keys people sent with a request that makes or starts
 * something, each with what the request was and what it was answered, so the
 * same request sent again is answered from here and nothing is done twice.
 */
export const idempotencyKeysMigration: Migration = {
  name: '20261222000200-idempotency-keys',
  async up(database: Knex) {
    await database.schema.createTable('idempotency_keys', (table) => {
      table
        .text('owner_id')
        .notNullable()
        .references('id')
        .inTable('user')
        .onDelete('CASCADE')
      table.text('key').notNullable()
      table.text('fingerprint').notNullable()
      table.text('state').notNullable()
      table.jsonb('answer')
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.primary(['owner_id', 'key'])
      table.index(['created_at'])
    })
  },
  async down(database: Knex) {
    await database.schema.dropTableIfExists('idempotency_keys')
  },
}
