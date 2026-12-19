import type { Knex } from 'knex'

import type { Migration } from './index.ts'
import catalogue from './standard-luts.json' with { type: 'json' }

/** The grid of every standard LUT. */
const SIZE = 17
const SHIPPED_AT = '2026-12-19T00:00:00.000Z'
const BATCH = 100

/**
 * The standard LUTs that ship with Lemonify (standard LUTs decision 3): rows
 * of `luts` with no owner, which every User can use and nobody can delete.
 * Their files are in `standard-luts/`.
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
    const rows = catalogue.map(
      ({ id, name, category, contentHash, bytes }) => ({
        id,
        owner_id: null,
        category,
        content_hash: contentHash,
        name,
        dimension: 3,
        size: SIZE,
        bytes,
        created_at: SHIPPED_AT,
      }),
    )
    await database.batchInsert('luts', rows, BATCH)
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
