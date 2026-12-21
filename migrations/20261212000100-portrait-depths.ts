import type { Knex } from 'knex'

import type { Migration } from './index.ts'
import { withoutLibraryDepths } from './portrait-depths-conversion.ts'

/** How many rows each transaction converts. */
const BATCH = 100

/** The JSON columns that can hold a Portrait focus step or a patch that sets its depth. */
const COLUMNS: ReadonlyArray<
  readonly [table: string, key: readonly string[], column: string]
> = [
  ['documents', ['id'], 'pipeline'],
  ['history_entries', ['document_id', 'position'], 'patch'],
  ['workflow_runs', ['id'], 'used'],
]

/** A JSON column as the app's connection reads it: as text. */
function stored(column: unknown): unknown {
  return typeof column === 'string' ? JSON.parse(column) : column
}

/** Takes the library depths out of every row of one column that can hold one, in batches. */
async function convertColumn(
  database: Knex,
  [table, key, column]: (typeof COLUMNS)[number],
): Promise<void> {
  const keys: Array<Record<string, unknown>> = await database(table)
    .whereRaw('??::text like ?', [column, '%portrait-%'])
    .select([...key])
  for (let start = 0; start < keys.length; start += BATCH) {
    await database.transaction(async (trx) => {
      for (const where of keys.slice(start, start + BATCH)) {
        const row = await trx(table).where(where).first(column)
        const { value, sourceIds } = withoutLibraryDepths(stored(row?.[column]))
        if (sourceIds.size === 0) continue
        await trx(table)
          .where(where)
          .update({ [column]: JSON.stringify(value) })
        if (table === 'documents')
          await unlinkDepths(trx, String(where.id), value, sourceIds)
      }
    })
  }
}

/** Drops a document's links to the images its depths were, unless its pipeline still uses them some other way. */
async function unlinkDepths(
  trx: Knex.Transaction,
  documentId: string,
  pipeline: unknown,
  sourceIds: ReadonlySet<string>,
): Promise<void> {
  const text = JSON.stringify(pipeline)
  for (const sourceId of sourceIds) {
    if (text.includes(JSON.stringify(sourceId))) continue
    await trx('document_operands')
      .where({ document_id: documentId, source_id: sourceId })
      .delete()
  }
}

/**
 * The depths of documents' Portrait focus steps (AI tools decision 40): one
 * row a depth, kept beside its document like its strokes and deleted with it.
 * A step names its depth by the SHA-256 of the PNG. A depth that neither the
 * pipeline nor the Edit history names is dropped with the change that leaves
 * it behind. `owner_id` lets the owner's byte limit be summed in one read.
 * The depths steps kept in the library before are not carried over: they are
 * taken out of every stored pipeline, patch and run, so those steps say their
 * depth has not been worked out yet, and their images stay in the library.
 */
export const portraitDepthsMigration: Migration = {
  name: '20261212000100-portrait-depths',
  async up(database: Knex) {
    await database.schema.createTable('portrait_depths', (table) => {
      table
        .text('document_id')
        .notNullable()
        .references('id')
        .inTable('documents')
        .onDelete('CASCADE')
      table.text('digest').notNullable()
      table
        .text('owner_id')
        .notNullable()
        .references('id')
        .inTable('user')
        .onDelete('CASCADE')
      table.binary('png').notNullable()
      table.integer('bytes').notNullable()
      table.primary(['document_id', 'digest'])
      table.index(['owner_id', 'digest'])
    })
    for (const column of COLUMNS) await convertColumn(database, column)
  },
  async down(database: Knex) {
    await database.schema.dropTableIfExists('portrait_depths')
  },
}
