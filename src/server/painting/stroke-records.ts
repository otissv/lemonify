import { createHash } from 'node:crypto'

import {
  savedStroke,
  strokeDigestText,
} from '@/features/painting/stroke-digest'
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
  const simplified = savedStroke(stroke)
  const json = JSON.stringify(simplified)
  const digest = createHash('sha256')
    .update(strokeDigestText(parent?.digest, simplified))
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

/** An applied mask (`AppliedMaskSchema`): it carries every stroke of its painting itself, so its head is not one a document stores. */
function isAppliedMask(value: Record<string, unknown>): boolean {
  return (
    isRecord(value.mask) &&
    isRecord(value.canvas) &&
    Array.isArray(value.painting)
  )
}

/** The newest stroke of every painting in a pipeline, a step or an Edit history patch, at any depth; an applied mask's, which carries its strokes, is left out. */
export function paintingHeads(value: unknown): Set<string> {
  const heads = new Set<string>()
  const pending: unknown[] = [value]
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (Array.isArray(next)) {
      pending.push(...next)
      continue
    }
    if (!isRecord(next) || isAppliedMask(next)) continue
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
