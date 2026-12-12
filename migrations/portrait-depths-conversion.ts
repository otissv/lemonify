/**
 * How stored pipelines lose the depths Portrait focus steps kept in the
 * library (AI tools decision 40): those depths are not carried over, so a
 * step that named one has no depth, and a history patch that set one sets
 * none. It works on the JSON as it was stored, so it stays right however the
 * app's schemas change later.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A depth as the library kept it: a Source id and the key it was worked out from. */
function isLibraryDepth(value: unknown): boolean {
  return isRecord(value) && typeof value.sourceId === 'string'
}

/** `value` with every library depth taken out, and the Source ids those depths named. */
export function withoutLibraryDepths(value: unknown): {
  value: unknown
  sourceIds: Set<string>
} {
  const sourceIds = new Set<string>()
  function strip(next: unknown): unknown {
    if (Array.isArray(next)) return next.map(strip)
    if (!isRecord(next)) return next
    const copy: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(next)) {
      if (key === 'depth' && isLibraryDepth(entry) && isRecord(entry)) {
        sourceIds.add(String(entry.sourceId))
        if (next.type === 'set-portrait-depth') copy.depth = null
        continue
      }
      copy[key] = strip(entry)
    }
    return copy
  }
  return { value: strip(value), sourceIds }
}
