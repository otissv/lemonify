import type { Knex } from 'knex'

import { DataIntegrityError } from '../../errors.ts'
import type { PictureScore, SearchDao } from '../search-dao.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

/** The numbers as pgvector reads them: `[0.1,0.2,…]`. */
function vectorText(numbers: Float32Array): string {
  return `[${numbers.join(',')}]`
}

function numbersOfText(text: string): Float32Array {
  if (!text.startsWith('[') || !text.endsWith(']'))
    throw new DataIntegrityError('Search numbers could not be read.')
  const values = text.slice(1, -1).split(',')
  const numbers = new Float32Array(values.length)
  for (const [index, value] of values.entries()) {
    const number = Number(value)
    if (!Number.isFinite(number))
      throw new DataIntegrityError('Search numbers could not be read.')
    numbers[index] = number
  }
  return numbers
}

/**
 * Search by meaning's numbers in Postgres with pgvector (AI tools decision
 * 79): `<=>` is the cosine distance, so the score is one less it, and the
 * nearest are found and cut to the limit by the database.
 */
export class PostgresSearchDao implements SearchDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  async put(
    sourceId: string,
    model: string,
    numbers: Float32Array | null,
    createdAt: string,
  ): Promise<boolean> {
    try {
      await this.#database.raw(
        `insert into source_embeddings (source_id, model, embedding, created_at)
         select s.id, ?, ?::vector, ? from sources s where s.id = ?
         on conflict (source_id, model) do nothing`,
        [
          model,
          numbers === null ? null : vectorText(numbers),
          createdAt,
          sourceId,
        ],
      )
    } catch (error) {
      if (isForeignKeyViolation(error)) return false
      throw error
    }
    return this.has(sourceId, model)
  }

  async has(sourceId: string, model: string): Promise<boolean> {
    const row = await this.#database('source_embeddings')
      .where({ source_id: sourceId, model })
      .first('source_id')
    return row !== undefined
  }

  async numbersOf(
    sourceId: string,
    model: string,
  ): Promise<Float32Array | null> {
    const row: { embedding: string | null } | undefined = await this.#database(
      'source_embeddings',
    )
      .where({ source_id: sourceId, model })
      .first(this.#database.raw('embedding::text as embedding'))
    return row?.embedding == null ? null : numbersOfText(row.embedding)
  }

  #waitingQuery(model: string): Knex.QueryBuilder {
    return this.#database('sources as s').whereNotExists(
      this.#database('source_embeddings as e')
        .select(this.#database.raw('1'))
        .whereRaw('e.source_id = s.id')
        .andWhere('e.model', model),
    )
  }

  async waiting(
    ownerId: string,
    model: string,
    limit: number,
  ): Promise<string[]> {
    const rows: Array<{ id: string }> = await this.#waitingQuery(model)
      .where('s.owner_id', ownerId)
      .orderBy([
        { column: 's.created_at', order: 'asc' },
        { column: 's.id', order: 'asc' },
      ])
      .limit(limit)
      .select('s.id')
    return rows.map(({ id }) => id)
  }

  async countWaiting(ownerId: string, model: string): Promise<number> {
    const row = await this.#waitingQuery(model)
      .where('s.owner_id', ownerId)
      .count({ count: '*' })
      .first()
    return Number(row?.count ?? 0)
  }

  async ownersWaiting(model: string): Promise<string[]> {
    const rows: Array<{ owner_id: string }> =
      await this.#waitingQuery(model).distinct('s.owner_id')
    return rows.map(({ owner_id }) => owner_id)
  }

  async nearest(
    ownerId: string,
    model: string,
    numbers: Float32Array,
    limit: number,
    except?: string,
  ): Promise<PictureScore[]> {
    const target = vectorText(numbers)
    const query = this.#database('source_embeddings as e')
      .join('sources as s', 's.id', 'e.source_id')
      .where('s.owner_id', ownerId)
      .andWhere('e.model', model)
      .whereNotNull('e.embedding')
      .select(
        'e.source_id',
        this.#database.raw('1 - (e.embedding <=> ?::vector) as score', [
          target,
        ]),
      )
      .orderByRaw('e.embedding <=> ?::vector', [target])
      .orderBy('e.source_id', 'asc')
      .limit(limit)
    if (except !== undefined) query.whereNot('e.source_id', except)
    const rows: Array<{ source_id: string; score: number | string }> =
      await query
    return rows.map(({ source_id, score }) => ({
      sourceId: source_id,
      score: Number(score),
    }))
  }
}
