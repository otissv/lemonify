import type { Knex } from 'knex'

import type { PageRequest } from '../../lists/page.ts'

/** The columns that place a row in a list. */
export type PageColumns = {
  /** What the list is sorted on. */
  key: string
  id: string
}

/**
 * The asked-for page of a query's rows, in the list's order. The query says
 * which rows the list has and must not order or limit them itself. An index on
 * both columns lets the database go straight to the page.
 */
export async function pageRows<TRow extends object>(
  query: Knex.QueryBuilder,
  { key, id }: PageColumns,
  { limit, descending, from }: PageRequest,
): Promise<TRow[]> {
  const backwards = from?.backwards ?? false
  const downwards = descending !== backwards
  if (from !== undefined) {
    const { position } = from
    query.whereRaw(`(??, ??) ${downwards ? '<' : '>'} (?, ?)`, [
      key,
      id,
      position.key,
      position.id,
    ])
  }
  const direction = downwards ? 'desc' : 'asc'
  const rows: TRow[] = await query
    .orderBy(key, direction)
    .orderBy(id, direction)
    .limit(limit)
  return backwards ? rows.reverse() : rows
}
