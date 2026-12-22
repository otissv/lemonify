import type { Knex } from 'knex'

import { readStoredKeybindings } from '@/features/keybindings/keybindings-file'

import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'

import { DataIntegrityError } from '../../errors.ts'
import type { KeybindingDao, KeybindingRecord } from '../keybinding-dao.ts'

type KeybindingRow = {
  owner_id: string
  bindings: string
  updated_at: string
}

const UNREADABLE = 'Saved key bindings could not be read.'

function toRecord(row: KeybindingRow): KeybindingRecord {
  let json: unknown
  try {
    json = JSON.parse(row.bindings)
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE, { cause: error })
  }
  let overrides: KeybindingsFile
  try {
    overrides = readStoredKeybindings(json)
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE, { cause: error })
  }
  return {
    ownerId: row.owner_id,
    overrides,
    updatedAt: row.updated_at,
  }
}

export class PostgresKeybindingDao implements KeybindingDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async findByOwner(ownerId: string): Promise<KeybindingRecord | null> {
    const row: KeybindingRow | undefined = await this.#database('keybindings')
      .where({ owner_id: ownerId })
      .first()
    return row === undefined ? null : toRecord(row)
  }

  async save(
    { ownerId, overrides, updatedAt }: KeybindingRecord,
    expected: string | null,
  ): Promise<boolean> {
    const row = { bindings: JSON.stringify(overrides), updated_at: updatedAt }
    if (expected !== null) {
      const changed = await this.#database('keybindings')
        .where({ owner_id: ownerId, updated_at: expected })
        .update(row)
      return changed === 1
    }
    const created: Array<{ owner_id: string }> = await this.#database(
      'keybindings',
    )
      .insert({ owner_id: ownerId, ...row })
      .onConflict('owner_id')
      .ignore()
      .returning('owner_id')
    return created.length === 1
  }

  async deleteByOwner(
    ownerId: string,
    expected: string | null,
  ): Promise<boolean> {
    if (expected === null) return (await this.findByOwner(ownerId)) === null
    const deleted = await this.#database('keybindings')
      .where({ owner_id: ownerId, updated_at: expected })
      .delete()
    return deleted === 1
  }
}
