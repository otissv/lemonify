import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * The id of the request that queued a Job, so the log lines of the Job, in
 * whichever process runs it, name the request that caused them. Null for a Job
 * the app or a command queued.
 */
export const requestIdsMigration: Migration = {
  name: '20261222000100-request-ids',
  async up(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.text('request_id')
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.dropColumn('request_id')
    })
  },
}
