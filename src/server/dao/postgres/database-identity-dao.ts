import type { Knex } from 'knex'

import { databaseIdentitySchema } from '../../storage/bucket-owner.ts'
import type { DatabaseIdentity } from '../../storage/bucket-owner.ts'
import type { DatabaseIdentityDao } from '../database-identity-dao.ts'

export class PostgresDatabaseIdentityDao implements DatabaseIdentityDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async read(): Promise<DatabaseIdentity> {
    const row: unknown = await this.#database('database_identity').first(
      'id',
      this.#database.raw('current_database() AS name'),
    )
    return databaseIdentitySchema.parse(row)
  }
}
