import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * The addresses people asked to be told at, and every message for them. A
 * message is written in the same transaction as what it tells about, so none
 * is lost when a server stops, and is sent from here. What messages are signed
 * with is kept sealed with a key that is not in the database.
 */
export const webhooksMigration: Migration = {
  name: '20261226000400-webhooks',
  async up(database: Knex) {
    await database.schema.createTable('webhooks', (table) => {
      table.text('id').primary()
      table
        .text('owner_id')
        .notNullable()
        .references('id')
        .inTable('user')
        .onDelete('CASCADE')
      table.text('url').notNullable()
      table.jsonb('events').notNullable()
      table.text('sealed_secret').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('last_delivered_at', { useTz: true })
      table.timestamp('turned_off_at', { useTz: true })
      table.index(['owner_id', 'created_at'])
    })
    await database.schema.createTable('webhook_deliveries', (table) => {
      table.text('id').primary()
      table
        .text('webhook_id')
        .notNullable()
        .references('id')
        .inTable('webhooks')
        .onDelete('CASCADE')
      table.text('type').notNullable()
      table.text('subject_id')
      table.text('body').notNullable()
      table
        .text('state')
        .notNullable()
        .checkIn(['waiting', 'delivered', 'failed'])
      table.integer('attempts').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('next_attempt_at', { useTz: true })
      table.text('problem')
      table.timestamp('finished_at', { useTz: true })
      table.index(['webhook_id', 'created_at', 'id'])
      table.index(['created_at'])
      table.index(['webhook_id', 'next_attempt_at'], 'webhook_deliveries_due', {
        predicate: database.whereNotNull('next_attempt_at'),
      })
    })
  },
  async down(database: Knex) {
    await database.schema.dropTableIfExists('webhook_deliveries')
    await database.schema.dropTableIfExists('webhooks')
  },
}
