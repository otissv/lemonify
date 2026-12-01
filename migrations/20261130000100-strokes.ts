import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * The strokes painted on documents' image layers (decision 15 of the painting
 * to-do): one row a stroke, kept beside its document and deleted with it. A
 * layer's painting names its newest stroke, and each stroke names the one
 * before it. `owner_id` lets the owner's byte limit be summed in one read.
 */
export const strokesMigration: Migration = {
  name: '20261130000100-strokes',
  async up(database: Knex) {
    await database.schema.createTable('strokes', (table) => {
      table
        .text('document_id')
        .notNullable()
        .references('id')
        .inTable('documents')
        .onDelete('CASCADE')
      table.text('id').notNullable()
      table
        .text('owner_id')
        .notNullable()
        .references('id')
        .inTable('user')
        .onDelete('CASCADE')
      table.text('parent_id')
      table.integer('position').notNullable()
      table.jsonb('stroke').notNullable()
      table.integer('bytes').notNullable()
      table.text('digest').notNullable()
      table.primary(['document_id', 'id'])
      table.index(['owner_id', 'id'])
    })
  },
  async down(database: Knex) {
    await database.schema.dropTableIfExists('strokes')
  },
}
