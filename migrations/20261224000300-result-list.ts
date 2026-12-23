import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** Lets a page of a person's results, or of a document's, be read in the order they were made, however many there are. */
export const resultListMigration: Migration = {
  name: '20261224000300-result-list',
  async up(database: Knex) {
    await database.schema.alterTable('results', (table) => {
      table.dropIndex(['owner_id', 'created_at'])
      table.dropIndex(['document_id'])
      table.index(['owner_id', 'created_at', 'id'])
      table.index(['document_id', 'created_at', 'id'])
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('results', (table) => {
      table.dropIndex(['document_id', 'created_at', 'id'])
      table.dropIndex(['owner_id', 'created_at', 'id'])
      table.index(['document_id'])
      table.index(['owner_id', 'created_at'])
    })
  },
}
