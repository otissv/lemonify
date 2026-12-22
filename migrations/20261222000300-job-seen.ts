import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * When the process running a Job last said it was still there. A server cannot
 * look up a process on another one, so it is how the others know that a server
 * stopped in the middle of a Job.
 */
export const jobSeenMigration: Migration = {
  name: '20261222000300-job-seen',
  async up(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.timestamp('seen_at', { useTz: true })
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.dropColumn('seen_at')
    })
  },
}
