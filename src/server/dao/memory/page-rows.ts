import type { PageRequest, Position } from '../../lists/page.ts'

function compare(a: Position, b: Position): number {
  if (a.key !== b.key) return a.key < b.key ? -1 : 1
  if (a.id === b.id) return 0
  return a.id < b.id ? -1 : 1
}

/** The asked-for page of items held in memory, as `pageRows` gives it from Postgres. */
export function pageItems<T>(
  items: ReadonlyArray<T>,
  positionOf: (item: T) => Position,
  { limit, descending, from }: PageRequest,
): T[] {
  const direction = descending ? -1 : 1
  const sorted = [...items].sort(
    (a, b) => direction * compare(positionOf(a), positionOf(b)),
  )
  if (from === undefined) return sorted.slice(0, limit)
  const { position, backwards } = from
  const side = backwards ? -1 : 1
  const beyond = sorted.filter(
    (item) => side * direction * compare(positionOf(item), position) > 0,
  )
  return backwards ? beyond.slice(-limit) : beyond.slice(0, limit)
}
