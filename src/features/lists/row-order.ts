import type { ListRow } from '@/features/lists/row-lists'

/** Where a row goes in a list: beside another. */
export type RowPlace = { before: string } | { after: string }

export function withoutRow<TRow extends ListRow>(
  items: ReadonlyArray<TRow>,
  id: string,
): TRow[] {
  return items.filter((item) => item.id !== id)
}

/** `items` with `row` beside the one `place` names, or as they were when that one is not among them. */
export function placed<TRow extends ListRow>(
  items: ReadonlyArray<TRow>,
  row: TRow,
  place: RowPlace,
): ReadonlyArray<TRow> {
  const beside = 'before' in place ? place.before : place.after
  if (beside === row.id) return items
  const rest = withoutRow(items, row.id)
  const at = rest.findIndex(({ id }) => id === beside)
  if (at === -1) return items
  const start = 'before' in place ? at : at + 1
  return [...rest.slice(0, start), row, ...rest.slice(start)]
}

/** Where a row is among the others: after the one before it, or before the first. */
export function placeOf(
  items: ReadonlyArray<ListRow>,
  id: string,
): RowPlace | undefined {
  const at = items.findIndex((item) => item.id === id)
  const previous = items[at - 1]
  const next = items[at + 1]
  if (previous !== undefined) return { after: previous.id }
  return next === undefined ? undefined : { before: next.id }
}
