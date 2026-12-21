import {
  lastVisitOfKind,
  type VisitTrail,
  type VisitedItem,
  type VisitedKind,
} from '@/features/documents/visit-trail'

export type VisitTarget =
  | { kind: 'home' }
  | { kind: 'document'; id: string }
  | { kind: 'workflow'; id: string }

interface ListedItem {
  id: string
  updatedAt: string
}

/** Where showing documents or workflows should open: the last one of that kind visited, or the newest, or home when there is none. */
export function lastVisitTarget(
  kind: VisitedKind,
  trail: VisitTrail,
  documents: ReadonlyArray<ListedItem>,
  workflows: ReadonlyArray<ListedItem>,
): VisitTarget {
  const existing: VisitedItem[] = [
    ...documents.map(({ id }) => ({ id, kind: 'document' as const })),
    ...workflows.map(({ id }) => ({ id, kind: 'workflow' as const })),
  ]
  const fromTrail = lastVisitOfKind(trail, kind, existing)
  if (fromTrail !== undefined) {
    return { kind: fromTrail.kind, id: fromTrail.id }
  }
  const list = kind === 'document' ? documents : workflows
  const newest = [...list].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  )[0]
  if (newest !== undefined) return { kind, id: newest.id }
  return { kind: 'home' }
}
