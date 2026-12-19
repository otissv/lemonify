import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** A link from a document or workflow to a LUT it uses: deleting the item drops it, and the LUT cannot be deleted while it stands. */
async function linkTable(
  database: Knex,
  name: string,
  column: string,
  items: string,
): Promise<void> {
  await database.schema.createTable(name, (table) => {
    table
      .text(column)
      .notNullable()
      .references('id')
      .inTable(items)
      .onDelete('CASCADE')
    table
      .text('lut_id')
      .notNullable()
      .references('id')
      .inTable('luts')
      .onDelete('RESTRICT')
    table.primary([column, 'lut_id'])
    table.index(['lut_id'])
  })
}

/**
 * The LUTs in each person's library (LUT decision 6). A LUT is kept as a file
 * named by its content hash, so the same LUT added twice is one. No stored
 * document or workflow can use a LUT yet, so there is nothing to link.
 */
export const lutsMigration: Migration = {
  name: '20261219000100-luts',
  async up(database: Knex) {
    await database.schema.createTable('luts', (table) => {
      table.text('id').primary()
      table
        .text('owner_id')
        .notNullable()
        .references('id')
        .inTable('user')
        .onDelete('CASCADE')
      table.text('content_hash').notNullable()
      table.text('name').notNullable()
      table.integer('dimension').notNullable()
      table.integer('size').notNullable()
      table.bigInteger('bytes').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.unique(['owner_id', 'content_hash'])
      table.index(['content_hash'])
    })
    await linkTable(database, 'document_luts', 'document_id', 'documents')
    await linkTable(database, 'workflow_luts', 'workflow_id', 'workflows')
  },
  async down(database: Knex) {
    await database.schema.dropTable('workflow_luts')
    await database.schema.dropTable('document_luts')
    await database.schema.dropTable('luts')
  },
}
