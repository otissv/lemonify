import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** Lets the jobs that ended lately be counted, and the old ones found, without reading every job. */
export const jobEndsMigration: Migration = {
  name: '20261226000100-job-ends',
  async up(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.index(['finished_at'])
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.dropIndex(['finished_at'])
    })
  },
}
