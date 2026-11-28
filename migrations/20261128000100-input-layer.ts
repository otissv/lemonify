import type { Knex } from 'knex'

import type { Migration } from './index.ts'
import {
  definitionWithInputLayer,
  definitionWithoutInputLayer,
  usedWith,
} from './input-layer-conversion.ts'
import type { StoredDefinition } from './input-layer-conversion.ts'

/** How many rows each transaction converts. */
const BATCH = 100

type Convert = (definition: unknown) => StoredDefinition

/** A JSON column as the app's connection reads it: as text. */
function stored(column: string): unknown {
  return JSON.parse(column)
}

/** The value with every object's keys in order, so two equal values print the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value === null || typeof value !== 'object') return value
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(value).sort()) {
    sorted[key] = canonical(Reflect.get(value, key))
  }
  return sorted
}

/** Whether two JSON values are equal, whatever order their keys are in. */
function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

/** Converts every workflow in batches by id; a workflow it changes loses its Edit history, whose patches were written for the slot it no longer has. */
async function convertWorkflows(
  database: Knex,
  convert: Convert,
): Promise<void> {
  let after = ''
  for (;;) {
    const rows: Array<{ id: string; definition: string }> = await database(
      'workflows',
    )
      .where('id', '>', after)
      .orderBy('id')
      .limit(BATCH)
      .select('id', 'definition')
    const last = rows.at(-1)
    if (last === undefined) return
    await database.transaction(async (trx) => {
      for (const row of rows) {
        const before = stored(row.definition)
        const definition = convert(before)
        if (sameJson(definition, before)) continue
        await trx('workflows')
          .where({ id: row.id })
          .update({ definition: JSON.stringify(definition), history_cursor: 0 })
        await trx('workflow_history').where({ workflow_id: row.id }).delete()
      }
    })
    after = last.id
  }
}

/** Converts every run's definition, and the workflows in its snapshot of what its layers use, in batches by id. */
async function convertRuns(database: Knex, convert: Convert): Promise<void> {
  let after = ''
  for (;;) {
    const rows: Array<{ id: string; definition: string; used: string }> =
      await database('workflow_runs')
        .where('id', '>', after)
        .orderBy('id')
        .limit(BATCH)
        .select('id', 'definition', 'used')
    const last = rows.at(-1)
    if (last === undefined) return
    await database.transaction(async (trx) => {
      for (const row of rows) {
        await trx('workflow_runs')
          .where({ id: row.id })
          .update({
            definition: JSON.stringify(convert(stored(row.definition))),
            used: JSON.stringify(usedWith(stored(row.used), convert)),
          })
      }
    })
    after = last.id
  }
}

/** Gives every stored workflow and run its input layer (input layer to-do, decision 8, existing workflows and runs). */
export const inputLayerMigration: Migration = {
  name: '20261128000100-input-layer',
  async up(database) {
    await convertWorkflows(database, definitionWithInputLayer)
    await convertRuns(database, definitionWithInputLayer)
  },
  async down(database) {
    await convertWorkflows(database, definitionWithoutInputLayer)
    await convertRuns(database, definitionWithoutInputLayer)
  },
}
