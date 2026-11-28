import type { Knex } from 'knex'
import { z } from 'zod'

import type { Migration } from './index.ts'

/** How many workflows each read links. */
const BATCH = 100

/**
 * The library images a stored workflow uses, read from the JSON as it was
 * stored when this was written, with shapes of its own so it stays right
 * however the app's schemas change later: its input images, the image of an
 * image or workflow layer, and the second images of the boolean, joinChannel
 * and composite operations, at any depth.
 */
const IdSchema = z.string().min(1)
const StepSchema = z.looseObject({
  kind: z.string().optional(),
  op: z.string().optional(),
  sourceId: z.unknown().optional(),
  options: z.unknown().optional(),
  steps: z.array(z.unknown()).optional(),
})
const DefinitionSchema = z.looseObject({
  inputs: z.array(z.unknown()).optional(),
  pipeline: z.looseObject({ steps: z.array(z.unknown()) }).optional(),
})
const OperandSchema = z.looseObject({ operand: IdSchema })
const JoinSchema = z.looseObject({
  images: z.union([IdSchema, z.array(z.unknown())]),
})
const CompositeSchema = z.looseObject({
  images: z.array(z.looseObject({ input: z.unknown() })),
})
const LAYERS_WITH_IMAGES: ReadonlySet<string> = new Set([
  'image-layer',
  'workflow-layer',
])

function addId(ids: Set<string>, value: unknown): void {
  const id = IdSchema.safeParse(value)
  if (id.success) ids.add(id.data)
}

function sharpOperands(
  op: string | undefined,
  options: unknown,
  ids: Set<string>,
): void {
  if (op === 'boolean') {
    const operand = OperandSchema.safeParse(options)
    if (operand.success) ids.add(operand.data.operand)
    return
  }
  if (op === 'joinChannel') {
    const join = JoinSchema.safeParse(options)
    if (!join.success) return
    const { images } = join.data
    if (typeof images === 'string') ids.add(images)
    else for (const image of images) addId(ids, image)
    return
  }
  if (op === 'composite') {
    const composite = CompositeSchema.safeParse(options)
    if (!composite.success) return
    for (const layer of composite.data.images) addId(ids, layer.input)
  }
}

function stepOperands(value: unknown, ids: Set<string>): void {
  const step = StepSchema.safeParse(value)
  if (!step.success) return
  const { kind, op, sourceId, options, steps } = step.data
  for (const child of steps ?? []) stepOperands(child, ids)
  if (kind !== undefined && LAYERS_WITH_IMAGES.has(kind)) addId(ids, sourceId)
  if (kind === 'sharp') sharpOperands(op, options, ids)
}

function storedSourceIds(text: string): string[] {
  const definition = DefinitionSchema.safeParse(JSON.parse(text))
  if (!definition.success) return []
  const ids = new Set<string>()
  for (const input of definition.data.inputs ?? []) addId(ids, input)
  for (const step of definition.data.pipeline?.steps ?? []) {
    stepOperands(step, ids)
  }
  return [...ids]
}

async function createTable(database: Knex): Promise<void> {
  await database.schema.createTable('workflow_operands', (table) => {
    table
      .text('workflow_id')
      .notNullable()
      .references('id')
      .inTable('workflows')
      .onDelete('CASCADE')
    table
      .text('source_id')
      .notNullable()
      .references('id')
      .inTable('sources')
      .onDelete('RESTRICT')
    table.primary(['workflow_id', 'source_id'])
    table.index(['source_id'])
  })
}

/** Links every stored workflow to the images it uses that still exist; an image deleted before this ran is already gone from the library. */
async function linkStoredWorkflows(database: Knex): Promise<void> {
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
        const ids = storedSourceIds(row.definition)
        if (ids.length === 0) continue
        const existing: Array<{ id: string }> = await trx('sources')
          .whereIn('id', ids)
          .select('id')
        if (existing.length === 0) continue
        await trx('workflow_operands').insert(
          existing.map(({ id }) => ({ workflow_id: row.id, source_id: id })),
        )
      }
    })
    after = last.id
  }
}

/**
 * Keeps a library image a workflow uses from being deleted, as
 * `document_operands` does for documents: the workflow DAO writes the links
 * with each definition, and the database refuses a delete that raced a
 * change adding the image.
 */
export const workflowOperandsMigration: Migration = {
  name: '20261128000200-workflow-operands',
  async up(database) {
    await createTable(database)
    await linkStoredWorkflows(database)
  },
  async down(database) {
    await database.schema.dropTableIfExists('workflow_operands')
  },
}
