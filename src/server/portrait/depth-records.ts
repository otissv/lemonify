import { createHash } from 'node:crypto'

/** A Portrait focus depth as it is stored beside its document (AI tools decision 40): the grey PNG and its SHA-256, which the step names it by. */
export type DepthRecord = {
  digest: string
  png: Uint8Array
}

/** The depth as it is stored, named by its content. */
export function storedDepth(png: Uint8Array): DepthRecord {
  return { digest: createHash('sha256').update(png).digest('hex'), png }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The depths a pipeline, a step or an Edit history patch names, at any depth: every `depth` that carries a `digest`, as the database finds them with `$.**.depth.digest`. */
export function depthDigests(value: unknown): Set<string> {
  const digests = new Set<string>()
  const pending: unknown[] = [value]
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (Array.isArray(next)) {
      pending.push(...next)
      continue
    }
    if (!isRecord(next)) continue
    const depth = next.depth
    if (isRecord(depth) && typeof depth.digest === 'string')
      digests.add(depth.digest)
    pending.push(...Object.values(next))
  }
  return digests
}
