import { lastVisitOfKind } from '@/features/documents/visit-trail'
import type {
  VisitTrail,
  VisitedItem,
  VisitedKind,
} from '@/features/documents/visit-trail'

/** Where showing documents or workflows opens: the last one of that kind visited, or else the newest, or undefined when there is none. */
export async function lastVisitTarget(
  kind: VisitedKind,
  trail: VisitTrail,
  newestOf: (kind: VisitedKind) => Promise<string | undefined>,
): Promise<VisitedItem | undefined> {
  const visited = lastVisitOfKind(trail, kind)
  if (visited !== undefined) return visited
  const id = await newestOf(kind)
  return id === undefined ? undefined : { kind, id }
}
