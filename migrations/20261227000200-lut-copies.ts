import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** A library can hold several LUTs with the same colours, each with its own name and recipe (LUT lab decision 9). */
export const lutCopiesMigration: Migration = {
  name: '20261227000200-lut-copies',
  async up(database: Knex) {
    await database.schema.alterTable('luts', (table) => {
      table.dropUnique(['owner_id', 'content_hash'])
      table.index(['owner_id', 'content_hash'])
    })
  },
  async down(database: Knex) {
    // Refused while someone has two LUTs with the same colours.
    await database.schema.alterTable('luts', (table) => {
      table.dropIndex(['owner_id', 'content_hash'])
      table.unique(['owner_id', 'content_hash'])
    })
  },
}
