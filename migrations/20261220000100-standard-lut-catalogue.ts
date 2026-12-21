import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * What the standard LUT catalogue says of each LUT beside its name: the group
 * within its category and what it does to colour. The rows themselves are
 * brought up to the catalogue after every migration run.
 */
export const standardLutCatalogueMigration: Migration = {
  name: '20261220000100-standard-lut-catalogue',
  async up(database: Knex) {
    await database.schema.alterTable('luts', (table) => {
      table.text('subcategory')
      table.text('description')
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('luts', (table) => {
      table.dropColumn('subcategory')
      table.dropColumn('description')
    })
  },
}
