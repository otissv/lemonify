import type { Pipeline } from '@/features/pipeline/pipeline'
import { DEPTH_GONE } from '@/features/portrait-focus/portrait-focus'

import type { DocumentDao, NewDepths } from '../dao/document-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import { depthDigests } from '../portrait/depth-records.ts'
import type { DepthRecord } from '../portrait/depth-records.ts'

/**
 * The depths to store with a pipeline (AI tools decision 40): each one a
 * Portrait focus step names that the document does not keep yet, from those
 * `given` with the change or, as when a document is copied, from another of
 * the actor's documents. A depth found nowhere is refused, so a step never
 * names a depth its document does not keep.
 */
export async function keptDepths(
  documents: Pick<DocumentDao, 'findDepth' | 'ownedDepth'>,
  actor: Actor,
  documentId: string,
  pipeline: Pipeline,
  given: ReadonlyArray<DepthRecord>,
  byteLimit: number,
): Promise<NewDepths> {
  const sent = new Map(given.map((depth) => [depth.digest, depth]))
  const depths: DepthRecord[] = []
  for (const digest of depthDigests(pipeline)) {
    const fresh = sent.get(digest)
    if (fresh !== undefined) {
      depths.push(fresh)
      continue
    }
    if ((await documents.findDepth(documentId, digest)) !== null) continue
    const png = await documents.ownedDepth(actor.userId, digest)
    if (png === null) throw new ValidationError(DEPTH_GONE)
    depths.push({ digest, png })
  }
  return { depths, byteLimit }
}
