import { createHash } from 'node:crypto'

import { simplifyPoints } from '@/features/painting/simplify-stroke'
import type { Stroke } from '@/features/painting/stroke'

/** A stroke as it is stored beside its document: simplified, after its parent in the chain, with its size and a digest of everything painted up to it. */
export type StrokeRecord = {
  id: string
  /** The stroke painted before it on the same layer; null for the first. */
  parentId: string | null
  /** Its place along the chain, the first stroke being 1. */
  position: number
  stroke: Stroke
  /** The size of the stored stroke, which counts toward the owner's limit. */
  bytes: number
  /** SHA-256 of the parent's digest and this stroke: it names the whole painting up to here by content, as render keys need. */
  digest: string
}

/** The stroke as it is saved: its points simplified, after `parent` (null for a layer's first stroke). */
export function storedStroke(
  stroke: Stroke,
  parent: StrokeRecord | null,
): StrokeRecord {
  const simplified: Stroke = {
    ...stroke,
    points: simplifyPoints(stroke.points, stroke.brush.size),
  }
  const json = JSON.stringify(simplified)
  const digest = createHash('sha256')
    .update(parent?.digest ?? '')
    .update('\n')
    .update(json)
    .digest('hex')
  return {
    id: stroke.id,
    parentId: parent?.id ?? null,
    position: (parent?.position ?? 0) + 1,
    stroke: simplified,
    bytes: Buffer.byteLength(json),
    digest,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The newest stroke of every painting in a pipeline, a step or an Edit history patch, at any depth. */
export function paintingHeads(value: unknown): Set<string> {
  const heads = new Set<string>()
  const pending: unknown[] = [value]
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (Array.isArray(next)) {
      pending.push(...next)
      continue
    }
    if (!isRecord(next)) continue
    const painting = next.painting
    if (isRecord(painting) && typeof painting.head === 'string') {
      heads.add(painting.head)
    }
    pending.push(...Object.values(next))
  }
  return heads
}

/** The strokes that some painting still reaches: each head and every stroke before it. */
export function reachableStrokeIds(
  strokes: ReadonlyArray<{ id: string; parentId: string | null }>,
  heads: Iterable<string>,
): Set<string> {
  const parents = new Map(strokes.map((each) => [each.id, each.parentId]))
  const reached = new Set<string>()
  for (const head of heads) {
    let at: string | null | undefined = head
    while (at != null && parents.has(at) && !reached.has(at)) {
      reached.add(at)
      at = parents.get(at)
    }
  }
  return reached
}
