import type { Knex } from 'knex'
import { z } from 'zod'

import type { MaintenanceLockDao } from '../maintenance-lock-dao.ts'

const TRY_LOCK =
  'SELECT pg_try_advisory_xact_lock(hashtext(current_schema()), hashtext(?)) AS held'
const LOCK_NAME = 'lemonify-maintenance'

const answerSchema = z.object({
  rows: z.tuple([z.object({ held: z.boolean() })]),
})

/** The lock ends with its transaction, so a server that dies lets go of it. */
export class PostgresMaintenanceLockDao implements MaintenanceLockDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  whileHeld(work: () => Promise<void>): Promise<boolean> {
    return this.#database.transaction(async (transaction) => {
      const answer: unknown = await transaction.raw(TRY_LOCK, [LOCK_NAME])
      const [{ held }] = answerSchema.parse(answer).rows
      if (held) await work()
      return held
    })
  }
}
