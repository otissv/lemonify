import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * Each library picture's caption (AI tools decisions 85 to 91): one row per
 * picture, deleted with it. The model's caption names the model; a person's
 * edit replaces it and is never written over (decision 89). A picture the
 * model could not caption keeps a row with no text, so it is not tried again.
 */
export const sourceCaptionsMigration: Migration = {
  name: '20261214000200-source-captions',
  async up(database: Knex) {
    await database.schema.createTable('source_captions', (table) => {
      table
        .text('source_id')
        .primary()
        .references('id')
        .inTable('sources')
        .onDelete('CASCADE')
      table.text('caption').nullable()
      table.text('written_by').notNullable()
      table.text('model').nullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()
    })
    await database.raw(
      `alter table source_captions
         add constraint source_captions_written_by check (
           (written_by = 'model' and model is not null)
           or (written_by = 'person' and model is null and caption is not null)
         )`,
    )
  },
  async down(database: Knex) {
    await database.schema.dropTable('source_captions')
  },
}
