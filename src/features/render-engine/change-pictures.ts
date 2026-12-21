import type { RenderCache } from '@/features/render-engine/render-cache'
import { RenderNodeKind, readsOf } from '@/features/render-engine/render-graph'
import type {
  RenderNode,
  RenderRequest,
} from '@/features/render-engine/render-graph'

/** How many series are followed; the oldest is forgotten past it, its pictures left to the cache to free. */
export const FOLLOWED_SERIES = 256

/** The series each picture of a request comes from: its own when a stroke is laid in it, and those of every picture it reads. */
function seriesByKey(
  nodes: ReadonlyArray<RenderNode>,
): ReadonlyMap<string, ReadonlySet<string>> {
  const byKey = new Map<string, RenderNode>()
  for (const node of nodes) byKey.set(node.key, node)
  const found = new Map<string, ReadonlySet<string>>()
  const NONE: ReadonlySet<string> = new Set()

  function seriesOf(key: string): ReadonlySet<string> {
    const known = found.get(key)
    if (known !== undefined) return known
    const node = byKey.get(key)
    if (node === undefined) return NONE
    found.set(key, NONE)
    const series = new Set<string>()
    if (node.kind === RenderNodeKind.Laid) series.add(node.series)
    for (const input of readsOf(node)) {
      for (const from of seriesOf(input)) series.add(from)
    }
    found.set(key, series)
    return series
  }

  for (const node of nodes) seriesOf(node.key)
  return found
}

/**
 * The pictures drawn for the latest change of each stroke being drawn, by
 * series: the stroke laid, and every picture of that render that reads it.
 * Each change of a stroke has keys of its own, so once the next change is
 * drawn nothing asks for those pictures again. Left in the cache they fill
 * the texture memory within one stroke, and from then on every pen move
 * destroys textures to make room and makes them again, which costs more on
 * every move. So they are freed as soon as the next change is drawn, and
 * their textures, the same sizes as the next change needs, are used again.
 *
 * Only what a later change of the same series replaces is freed: the
 * pictures of a stroke that is no longer drawn, like any other, stay until
 * the cache frees them for room.
 */
export class ChangePictures {
  /** By series, the oldest drawn first. */
  readonly #bySeries = new Map<string, ReadonlySet<string>>()

  /** Takes note of a request that has been drawn, and frees what the change before of each of its series drew that this request does not. */
  drawn(request: RenderRequest, cache: RenderCache): void {
    const series = seriesByKey(request.nodes)
    const pictures = new Map<string, Set<string>>()
    for (const [key, from] of series) {
      for (const each of from) {
        const keys = pictures.get(each) ?? new Set<string>()
        keys.add(key)
        pictures.set(each, keys)
      }
    }
    for (const [each, keys] of pictures) {
      for (const before of this.#bySeries.get(each) ?? []) {
        if (!series.has(before)) cache.free(before)
      }
      this.#bySeries.delete(each)
      this.#bySeries.set(each, keys)
    }
    for (const oldest of this.#bySeries.keys()) {
      if (this.#bySeries.size <= FOLLOWED_SERIES) break
      this.#bySeries.delete(oldest)
    }
  }
}
