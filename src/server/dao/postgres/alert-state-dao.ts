import type { Knex } from 'knex'

import type { AlertState, AlertStateDao } from '../alert-state-dao.ts'

type AlertRow = { key: string; text: string; started_at: string }

/** Shared by every server, so of several that see the same queue one tells about it. */
export class PostgresAlertStateDao implements AlertStateDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async begin({ key, text, startedAt }: AlertState): Promise<boolean> {
    const added: Array<Pick<AlertRow, 'key'>> = await this.#database('alerts')
      .insert({ key, text, started_at: startedAt })
      .onConflict('key')
      .ignore()
      .returning('key')
    return added.length === 1
  }

  async end(key: string): Promise<boolean> {
    return (await this.#database('alerts').where({ key }).delete()) === 1
  }

  async list(): Promise<AlertState[]> {
    const rows: AlertRow[] = await this.#database('alerts').orderBy('key')
    return rows.map(({ key, text, started_at }) => ({
      key,
      text,
      startedAt: started_at,
    }))
  }
}
