import type { NamedItem } from '@/features/pipeline/named-item'

export type VisitedKind = NamedItem['kind']

export type VisitedItem = Pick<NamedItem, 'id' | 'kind'>

/** The documents and workflows opened in this browser tab, oldest first; the last is the one on screen. One that is deleted leaves it. */
export type VisitTrail = ReadonlyArray<VisitedItem>

export function visitInTrail(trail: VisitTrail, item: VisitedItem): VisitTrail {
  if (trail.at(-1)?.id === item.id) return trail
  return [...closeInTrail(trail, item.id), item]
}

export function closeInTrail(trail: VisitTrail, id: string): VisitTrail {
  return trail.filter((visited) => visited.id !== id)
}

/** The document or workflow of `kind` opened most recently, or undefined when none was. */
export function lastVisitOfKind(
  trail: VisitTrail,
  kind: VisitedKind,
): VisitedItem | undefined {
  return trail.filter((visited) => visited.kind === kind).at(-1)
}

/** Where closing a page goes: the document or workflow opened most recently before it, or undefined when there is none (the welcome page). */
export function previousVisit(
  trail: VisitTrail,
  closing: string,
): VisitedItem | undefined {
  return closeInTrail(trail, closing).at(-1)
}
