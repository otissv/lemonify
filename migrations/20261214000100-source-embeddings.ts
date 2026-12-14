import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * The numbers search by meaning compares (AI tools decisions 77 and 79): one
 * row per picture and model, in a pgvector column, deleted with the picture.
 * A picture the model could not read keeps a row with no numbers, so it is
 * not tried again and is never found. Needs the pgvector extension installed
 * on the Postgres server.
 */
export const sourceEmbeddingsMigration: Migration = {
  name: '20261214000100-source-embeddings',
  async up(database: Knex) {
    await database.raw('CREATE EXTENSION IF NOT EXISTS vector')
    await database.schema.createTable('source_embeddings', (table) => {
      table
        .text('source_id')
        .notNullable()
        .references('id')
        .inTable('sources')
        .onDelete('CASCADE')
      table.text('model').notNullable()
      table.specificType('embedding', 'vector(768)').nullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.primary(['source_id', 'model'])
    })
  },
  async down(database: Knex) {
    await database.schema.dropTable('source_embeddings')
  },
}
