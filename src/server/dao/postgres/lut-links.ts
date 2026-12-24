import type { Knex } from 'knex'

import { ValidationError } from '../../errors.ts'
import { MISSING_LUT_MESSAGE } from '../lut-dao.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

/** The table that links an item to the library LUTs it uses, and the columns naming the item. */
export type LutLinks = {
  table: 'document_luts' | 'workflow_luts' | 'recipe_luts'
  holder: Readonly<Record<string, string>>
}

/**
 * Links an item to the LUTs it uses now, in the transaction that writes it.
 * The links' foreign keys make a delete of a linked LUT fail, and a write
 * naming a deleted LUT fail, whichever of the two happens first.
 */
export async function linkLuts(
  trx: Knex.Transaction,
  { table, holder }: LutLinks,
  lutIds: ReadonlyArray<string>,
): Promise<void> {
  await trx(table)
    .where({ ...holder })
    .delete()
  if (lutIds.length === 0) return
  try {
    await trx(table).insert(
      lutIds.map((lutId) => ({ ...holder, lut_id: lutId })),
    )
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw new ValidationError(MISSING_LUT_MESSAGE, { cause: error })
    }
    throw error
  }
}
