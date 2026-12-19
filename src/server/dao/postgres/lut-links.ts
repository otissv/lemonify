import type { Knex } from 'knex'

import { ValidationError } from '../../errors.ts'
import { MISSING_LUT_MESSAGE } from '../lut-dao.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

/** The tables that link an item to the library LUTs it uses, and the column naming the item. */
export const LUT_LINKS = {
  document: { table: 'document_luts', column: 'document_id' },
  workflow: { table: 'workflow_luts', column: 'workflow_id' },
} as const

/**
 * Links an item to the LUTs it uses now, in the transaction that writes it.
 * The links' foreign keys make a delete of a linked LUT fail, and a write
 * naming a deleted LUT fail, whichever of the two happens first.
 */
export async function linkLuts(
  trx: Knex.Transaction,
  item: keyof typeof LUT_LINKS,
  itemId: string,
  lutIds: ReadonlyArray<string>,
): Promise<void> {
  const { table, column } = LUT_LINKS[item]
  await trx(table)
    .where({ [column]: itemId })
    .delete()
  if (lutIds.length === 0) return
  try {
    await trx(table).insert(
      lutIds.map((lutId) => ({ [column]: itemId, lut_id: lutId })),
    )
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw new ValidationError(MISSING_LUT_MESSAGE, { cause: error })
    }
    throw error
  }
}
