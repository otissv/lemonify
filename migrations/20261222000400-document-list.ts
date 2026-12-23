import type { Knex } from 'knex'

import type { Pipeline } from '../src/features/pipeline/pipeline.ts'
import { originalSourceId } from '../src/features/pipeline/pipeline.ts'
import type { Migration } from './index.ts'

/**
 * What the list of documents is read from without opening a pipeline: the
 * image each shows and a name that sorts as people sort names. The place is a
 * fraction, so a document goes between two others without moving the rest, and
 * the name and place have a revision of their own.
 */
export const documentListMigration: Migration = {
  name: '20261222000400-document-list',
  async up(database: Knex) {
    await database.schema.alterTable('documents', (table) => {
      table
        .text('original_source_id')
        .references('id')
        .inTable('sources')
        .onDelete('SET NULL')
      table.integer('details_revision').notNullable().defaultTo(0)
      table.double('position').notNullable().defaultTo(0).alter()
      table.specificType(
        'name_key',
        'text collate "und-x-icu" generated always as (lower(name)) stored',
      )
      table.index(['original_source_id'])
      table.index(['owner_id', 'created_at'])
      table.index(['owner_id', 'name_key'])
    })
    const rows: Array<{ id: string; pipeline: string }> = await database(
      'documents',
    ).select('id', 'pipeline')
    for (const { id, pipeline } of rows) {
      const sourceId = originalSourceId(JSON.parse(pipeline) as Pipeline)
      if (sourceId === undefined) continue
      await database('documents')
        .where({ id })
        .update({ original_source_id: sourceId })
    }
  },
  async down(database: Knex) {
    await database.schema.alterTable('documents', (table) => {
      table.dropColumn('original_source_id')
      table.dropColumn('details_revision')
      table.dropColumn('name_key')
      table.dropIndex(['owner_id', 'created_at'])
      table.integer('position').notNullable().defaultTo(0).alter()
    })
  },
}
