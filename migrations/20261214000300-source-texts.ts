import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * The text read in each library picture, and the script each person reads
 * with (AI tools decisions 92 to 98). A picture has one row, naming the
 * script it was read with, deleted with the picture; a picture with no text
 * keeps a row with empty text, so it is not read again. A picture whose row
 * names another script than its owner's waits to be read again, and its old
 * text stays searchable meanwhile (decision 93). A person with no row reads
 * with the default script.
 */
export const sourceTextsMigration: Migration = {
  name: '20261214000300-source-texts',
  async up(database: Knex) {
    await database.schema.createTable('source_texts', (table) => {
      table
        .text('source_id')
        .primary()
        .references('id')
        .inTable('sources')
        .onDelete('CASCADE')
      table.text('script').notNullable()
      table.text('text').notNullable()
      table.timestamp('read_at', { useTz: true }).notNullable()
    })
    await database.schema.createTable('user_text_scripts', (table) => {
      table
        .text('owner_id')
        .primary()
        .references('id')
        .inTable('user')
        .onDelete('CASCADE')
      table.text('script').notNullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()
    })
  },
  async down(database: Knex) {
    await database.schema.dropTable('user_text_scripts')
    await database.schema.dropTable('source_texts')
  },
}
