import type { Knex } from 'knex'

/** Where the Edit history of one document, workflow or recipe is: its table, and the columns that name what it belongs to. */
export type HistoryPlace = {
  table: string
  holder: Readonly<Record<string, string>>
}

type NewEntry = {
  /** The cursor: undone entries from here on are dropped. */
  position: number
  patch: unknown
  maxEntries: number
  now: string
}

/** Records a change at the cursor in the transaction that makes it, keeping at most `maxEntries`, and gives the new cursor. */
export async function recordEntry(
  trx: Knex.Transaction,
  { table, holder }: HistoryPlace,
  { position, patch, maxEntries, now }: NewEntry,
): Promise<number> {
  await trx(table)
    .where({ ...holder })
    .andWhere('position', '>=', position)
    .delete()
  await trx(table).insert({
    ...holder,
    position,
    patch: JSON.stringify(patch),
    created_at: now,
  })
  const cursor = position + 1
  await trx(table)
    .where({ ...holder })
    .andWhere('position', '<', cursor - maxEntries)
    .delete()
  return cursor
}

export async function entryAt<TRow>(
  database: Knex,
  { table, holder }: HistoryPlace,
  position: number,
): Promise<TRow | undefined> {
  return database(table)
    .where({ ...holder, position })
    .first()
}

/** The entries from position `from` up to but not including `to`, in order. */
export async function entriesBetween<TRow>(
  database: Knex,
  { table, holder }: HistoryPlace,
  from: number,
  to: number,
): Promise<TRow[]> {
  return database(table)
    .where({ ...holder })
    .andWhere('position', '>=', from)
    .andWhere('position', '<', to)
    .orderBy('position', 'asc')
}
