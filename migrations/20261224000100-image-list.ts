import type { Knex } from 'knex'

import type { Migration } from './index.ts'

const NAME_ORDER = 'natural_order'

/** What a page of the library is read from in each order; by name, picture 2 comes before picture 10. */
export const imageListMigration: Migration = {
  name: '20261224000100-image-list',
  async up(database: Knex) {
    await database.raw(
      "create collation ?? (provider = icu, locale = 'und-u-kn-true')",
      [NAME_ORDER],
    )
    await database.schema.alterTable('sources', (table) => {
      table.specificType(
        'name_key',
        `text collate ${NAME_ORDER} generated always as (lower(file_name)) stored`,
      )
      table.index(['owner_id', 'created_at', 'id'])
      table.index(['owner_id', 'name_key', 'id'])
      table.index(['owner_id', 'bytes', 'id'])
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('sources', (table) => {
      table.dropIndex(['owner_id', 'created_at', 'id'])
      table.dropIndex(['owner_id', 'bytes', 'id'])
      table.dropColumn('name_key')
    })
    await database.raw('drop collation ??', [NAME_ORDER])
  },
}
