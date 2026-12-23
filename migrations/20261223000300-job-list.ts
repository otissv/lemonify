import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/** Lets a page of a person's jobs be read in the order they were queued, however many there are. */
export const jobListMigration: Migration = {
  name: '20261223000300-job-list',
  async up(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.index(['owner_id', 'created_at', 'id'])
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.dropIndex(['owner_id', 'created_at', 'id'])
    })
  },
}
