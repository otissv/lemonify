import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * Renames the image layer to the pixel layer in everything stored (decision 12
 * of the agent painting to-do): the step kind in documents, workflows, runs,
 * jobs and every Edit history patch, and the key of the action that adds one in
 * each person's key bindings. Postgres prints a jsonb value with one space after
 * each colon, and a quote inside a string as \", so the text replaced can only
 * be the kind itself or the key itself, never a name a person typed.
 */
const JSON_COLUMNS: ReadonlyArray<readonly [table: string, column: string]> = [
  ['documents', 'pipeline'],
  ['history_entries', 'patch'],
  ['workflows', 'definition'],
  ['workflow_history', 'patch'],
  ['workflow_runs', 'definition'],
  ['workflow_runs', 'used'],
  ['jobs', 'payload'],
  ['jobs', 'result'],
]

const KIND = (kind: string): string => `"kind": "${kind}"`
const ACTION_KEY = (id: string): string => `"${id}":`

/** Replaces `from` with `to` in the printed JSON of a column, in the rows that hold it. */
async function replaceInColumn(
  database: Knex,
  table: string,
  column: string,
  from: string,
  to: string,
): Promise<void> {
  await database(table)
    .whereRaw('??::text like ?', [column, `%${from}%`])
    .update({
      [column]: database.raw('replace(??::text, ?, ?)::jsonb', [
        column,
        from,
        to,
      ]),
    })
}

async function rename(
  database: Knex,
  kinds: readonly [string, string],
  actions: readonly [string, string],
): Promise<void> {
  await database.transaction(async (trx) => {
    for (const [table, column] of JSON_COLUMNS) {
      await replaceInColumn(trx, table, column, KIND(kinds[0]), KIND(kinds[1]))
    }
    await replaceInColumn(
      trx,
      'keybindings',
      'bindings',
      ACTION_KEY(actions[0]),
      ACTION_KEY(actions[1]),
    )
  })
}

export const pixelLayerMigration: Migration = {
  name: '20261205000100-pixel-layer',
  async up(database) {
    await rename(
      database,
      ['image-layer', 'pixel-layer'],
      ['edit.addImageLayer', 'edit.addPixelLayer'],
    )
  },
  async down(database) {
    await rename(
      database,
      ['pixel-layer', 'image-layer'],
      ['edit.addPixelLayer', 'edit.addImageLayer'],
    )
  },
}
