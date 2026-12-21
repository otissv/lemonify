import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * Whether a Job's AI model ran on the CPU because the graphics card had too
 * little free memory (AI tools decision 49), so the website and the command
 * line can say so.
 */
export const ranOnCpuMigration: Migration = {
  name: '20261213000100-ran-on-cpu',
  async up(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.boolean('ran_on_cpu').notNullable().defaultTo(false)
    })
  },
  async down(database: Knex) {
    await database.schema.alterTable('jobs', (table) => {
      table.dropColumn('ran_on_cpu')
    })
  },
}
