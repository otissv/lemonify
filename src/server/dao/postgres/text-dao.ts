import type { Knex } from 'knex'
import { z } from 'zod'

import { DataIntegrityError } from '../../errors.ts'
import type {
  ChosenScript,
  OwnerWaiting,
  TextDao,
  TextRecord,
} from '../text-dao.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

const rowSchema = z.object({
  source_id: z.string(),
  script: z.string(),
  text: z.string(),
  read_at: z.iso.datetime({ offset: true }),
})

const ownerSchema = z.object({ owner_id: z.string(), script: z.string() })

function recordOf(row: unknown): TextRecord {
  const parsed = rowSchema.safeParse(row)
  if (!parsed.success)
    throw new DataIntegrityError("A picture's saved text could not be read.")
  const { source_id, script, text, read_at } = parsed.data
  return { sourceId: source_id, script, text, readAt: read_at }
}

/** Text read in library pictures and each person's script, in Postgres (AI tools decisions 92 to 98), deleted with the picture or person by foreign key. */
export class PostgresTextDao implements TextDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async put(
    sourceId: string,
    script: string,
    text: string,
    at: string,
  ): Promise<boolean> {
    try {
      const result = await this.#database.raw(
        `insert into source_texts (source_id, script, text, read_at)
         select s.id, ?, ?, ? from sources s where s.id = ?
         on conflict (source_id) do update set
           script = excluded.script, text = excluded.text, read_at = excluded.read_at`,
        [script, text, at, sourceId],
      )
      return Number(result.rowCount ?? 0) > 0
    } catch (error) {
      if (isForeignKeyViolation(error)) return false
      throw error
    }
  }

  async find(sourceId: string): Promise<TextRecord | null> {
    const row: unknown = await this.#database('source_texts')
      .where({ source_id: sourceId })
      .first()
    return row === undefined ? null : recordOf(row)
  }

  #waitingQuery(ownerId: string, script: string): Knex.QueryBuilder {
    return this.#database('sources as s')
      .where('s.owner_id', ownerId)
      .whereNotExists(
        this.#database('source_texts as t')
          .select(this.#database.raw('1'))
          .whereRaw('t.source_id = s.id')
          .where('t.script', script),
      )
  }

  async waiting(
    ownerId: string,
    script: string,
    limit: number,
  ): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.#waitingQuery(
      ownerId,
      script,
    )
      .orderBy([
        { column: 's.created_at', order: 'asc' },
        { column: 's.id', order: 'asc' },
      ])
      .limit(limit)
      .select('s.id')
    const ids: string[] = []
    for (const { id } of rows) ids.push(id)
    return ids
  }

  async countWaiting(ownerId: string, script: string): Promise<number> {
    const row = await this.#waitingQuery(ownerId, script)
      .count({ count: '*' })
      .first()
    return Number(row?.count ?? 0)
  }

  async ownersWaiting(defaultScript: string): Promise<OwnerWaiting[]> {
    const result = await this.#database.raw(
      `select distinct s.owner_id, coalesce(u.script, ?) as script
         from sources s
         left join user_text_scripts u on u.owner_id = s.owner_id
        where not exists (
          select 1 from source_texts t
           where t.source_id = s.id and t.script = coalesce(u.script, ?)
        )`,
      [defaultScript, defaultScript],
    )
    const parsed = z.array(ownerSchema).safeParse(result.rows)
    if (!parsed.success)
      throw new DataIntegrityError(
        'The people waiting for text reading could not be read.',
      )
    const owners: OwnerWaiting[] = []
    for (const { owner_id, script } of parsed.data)
      owners.push({ ownerId: owner_id, script })
    return owners
  }

  async scriptOf(ownerId: string): Promise<ChosenScript | null> {
    const row: { script: string; updated_at: string } | undefined =
      await this.#database('user_text_scripts')
        .where({ owner_id: ownerId })
        .first('script', 'updated_at')
    return row === undefined
      ? null
      : { script: row.script, updatedAt: row.updated_at }
  }

  async setScript(
    ownerId: string,
    { script, updatedAt }: ChosenScript,
    expected: string | null,
  ): Promise<boolean> {
    const row = { script, updated_at: updatedAt }
    if (expected !== null) {
      const changed = await this.#database('user_text_scripts')
        .where({ owner_id: ownerId, updated_at: expected })
        .update(row)
      return changed === 1
    }
    const created: Array<{ owner_id: string }> = await this.#database(
      'user_text_scripts',
    )
      .insert({ owner_id: ownerId, ...row })
      .onConflict('owner_id')
      .ignore()
      .returning('owner_id')
    return created.length === 1
  }
}
