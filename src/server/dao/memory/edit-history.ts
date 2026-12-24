/** The Edit history entries once `entry` is recorded at the cursor: undone ones from there on are dropped, and the oldest beyond `maxEntries`. */
export function withEntry<TEntry extends { position: number }>(
  entries: ReadonlyArray<TEntry>,
  entry: TEntry,
  maxEntries: number,
): TEntry[] {
  const oldest = entry.position + 1 - maxEntries
  const before = entries.filter(({ position }) => position < entry.position)
  return [...before, entry].filter(({ position }) => position >= oldest)
}

/** The entries from position `from` up to but not including `to`, in order. */
export function entriesBetween<TEntry extends { position: number }>(
  entries: ReadonlyArray<TEntry>,
  from: number,
  to: number,
): TEntry[] {
  return entries
    .filter(({ position }) => position >= from && position < to)
    .sort((a, b) => a.position - b.position)
}
