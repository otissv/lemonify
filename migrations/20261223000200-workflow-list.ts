import type { Knex } from 'knex'

import type { Migration } from './index.ts'

/**
 * What the list of workflows is read from without opening a definition, a
 * number for each run of a workflow, and a name no two of a person's
 * workflows share. Two saved at once could have had
 * the same one until now, so the later ones first get part of their id after
 * it.
 */
export const workflowListMigration: Migration = {
  name: '20261223000200-workflow-list',
  async up(database: Knex) {
    await database.raw(
      `update workflows set name = left(workflows.name, 60) || ' ' || left(workflows.id, 8)
         from (select id, row_number() over (partition by owner_id, lower(name) order by created_at, id) as place
                 from workflows) numbered
         where numbered.id = workflows.id and numbered.place > 1`,
    )
    await database.schema.alterTable('workflows', (table) => {
      table.integer('details_revision').notNullable().defaultTo(0)
      table.specificType(
        'name_key',
        'text collate "und-x-icu" generated always as (lower(name)) stored',
      )
      table.unique(['owner_id', 'name_key'])
      table.index(['owner_id', 'created_at'])
    })
    await database.schema.alterTable('workflow_runs', (table) => {
      table.integer('number').notNullable().defaultTo(1)
      table.index(['workflow_id', 'created_at'])
    })
    await database.raw(
      `update workflow_runs set number = numbered.place
         from (select id, row_number() over (partition by workflow_id order by created_at, id) as place
                 from workflow_runs) numbered
         where numbered.id = workflow_runs.id`,
    )
  },
  async down(database: Knex) {
    await database.schema.alterTable('workflow_runs', (table) => {
      table.dropIndex(['workflow_id', 'created_at'])
      table.dropColumn('number')
    })
    await database.schema.alterTable('workflows', (table) => {
      table.dropColumn('details_revision')
      table.dropColumn('name_key')
      table.dropIndex(['owner_id', 'created_at'])
    })
  },
}
