import type { Knex } from 'knex'

import type { Migration } from './index.ts'

const RECIPE_KEY = ['lut_id', 'owner_id'] as const

/**
 * The recipe of a LUT (LUT lab decision 2): each person's own list of colour
 * steps for a LUT they can use, with its Edit history, so a standard LUT has
 * one for everyone who edits it. A recipe goes with its LUT, and a LUT that a
 * step of another LUT's recipe uses cannot be deleted while it does.
 */
export const lutRecipesMigration: Migration = {
  name: '20261227000100-lut-recipes',
  async up(database: Knex) {
    await database.schema.createTable('lut_recipes', (table) => {
      table
        .text('lut_id')
        .notNullable()
        .references('id')
        .inTable('luts')
        .onDelete('CASCADE')
      table
        .text('owner_id')
        .notNullable()
        .references('id')
        .inTable('user')
        .onDelete('CASCADE')
      table.jsonb('steps').notNullable()
      table.integer('revision').notNullable()
      table.integer('history_cursor').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.timestamp('updated_at', { useTz: true }).notNullable()
      table.primary([...RECIPE_KEY])
      table.index(['owner_id'])
    })
    await database.schema.createTable('lut_recipe_history', (table) => {
      table.text('lut_id').notNullable()
      table.text('owner_id').notNullable()
      table.integer('position').notNullable()
      table.jsonb('patch').notNullable()
      table.timestamp('created_at', { useTz: true }).notNullable()
      table.primary([...RECIPE_KEY, 'position'])
      table
        .foreign([...RECIPE_KEY])
        .references([...RECIPE_KEY])
        .inTable('lut_recipes')
        .onDelete('CASCADE')
    })
    await database.schema.createTable('recipe_luts', (table) => {
      table.text('recipe_lut_id').notNullable()
      table.text('owner_id').notNullable()
      // Checked when the statement ends, so deleting a person takes their LUTs and recipes together.
      table.text('lut_id').notNullable().references('id').inTable('luts')
      table.primary(['recipe_lut_id', 'owner_id', 'lut_id'])
      table
        .foreign(['recipe_lut_id', 'owner_id'])
        .references([...RECIPE_KEY])
        .inTable('lut_recipes')
        .onDelete('CASCADE')
      table.index(['lut_id'])
    })
  },
  async down(database: Knex) {
    await database.schema.dropTable('recipe_luts')
    await database.schema.dropTable('lut_recipe_history')
    await database.schema.dropTable('lut_recipes')
  },
}
