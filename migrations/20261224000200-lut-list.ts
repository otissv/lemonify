import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** What a page of a person's LUTs, or of a category of the standard ones, is read from in each order; by name, LUT 2 comes before LUT 10. */
export const lutListMigration: Migration = {
  name: '20261224000200-lut-list',
  async up(database: Knex) {
    await database.schema.alterTable('luts', (table) => {
      table.specificType(
        'name_key',
        'text collate natural_order generated always as (lower(name)) stored',
      )
      table.index(['owner_id', 'created_at', 'id'])
      table.index(['owner_id', 'name_key', 'id'])
      table.index(['category', 'name_key', 'id'])
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('luts', (table) => {
      table.dropIndex(['owner_id', 'created_at', 'id'])
      table.dropColumn('name_key')
    })
  },
}
