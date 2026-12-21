import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * The standard LUTs that ship with Lemonify (standard LUTs decision 3): rows
 * of `luts` with no owner, which every User can use and nobody can delete.
 * They are listed in `standard-luts/catalogue.json`.
 */
export const standardLutsMigration: Migration = {
  name: '20261219000200-standard-luts',
  async up(database: Knex) {
    await database.schema.alterTable('luts', (table) => {
      table.setNullable('owner_id')
      table.text('category')
    })
    await database.raw(
      'ALTER TABLE luts ADD CONSTRAINT luts_standard CHECK ((owner_id IS NULL) = (category IS NOT NULL))',
    )
    await database.raw(
      'CREATE UNIQUE INDEX luts_standard_content ON luts (content_hash) WHERE owner_id IS NULL',
    )
  },
  async down(database: Knex) {
    // Refused while a Document or Workflow uses a standard LUT.
    await database('luts').whereNull('owner_id').delete()
    await database.raw('DROP INDEX luts_standard_content')
    await database.raw('ALTER TABLE luts DROP CONSTRAINT luts_standard')
    await database.schema.alterTable('luts', (table) => {
      table.dropColumn('category')
      table.dropNullable('owner_id')
    })
  },
}
