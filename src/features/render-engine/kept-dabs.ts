import type { RenderCache } from '@/features/render-engine/render-cache'
import type {
  RendererTexture,
  TextureSize,
} from '@/features/render-engine/renderer'
import { DAB_NUMBERS } from '@/features/render-engine/stroke-draws'
import type { LayDraw } from '@/features/render-engine/stroke-draws'

/** How many series are remembered; the oldest is forgotten past it, its dabs left to the cache to free. */
export const KEPT_SERIES = 64

/** The settled dabs of a series, drawn on a texture kept in the cache. */
export interface HeldDabs {
  key: string
  texture: RendererTexture
  /** How many of the change's first dabs it holds. */
  count: number
}

interface Kept {
  draw: LayDraw
  size: TextureSize
  held?: { key: string; count: number }
}

/** What is known of a change from the last: how many of its first dabs it shares with it (`settled`), and the texture holding the first `drawn` of them, when it was kept. */
export interface TakenDabs {
  settled: number
  texture?: RendererTexture
  drawn?: number
}

function sameLook(a: LayDraw, b: LayDraw): boolean {
  return (
    a.erase === b.erase &&
    a.hardness === b.hardness &&
    a.flow === b.flow &&
    a.colour.every((value, index) => value === b.colour[index]) &&
    a.clip.every((value, index) => value === b.clip[index])
  )
}

/** How many dabs from the first the two share. */
function sharedDabs(a: Float32Array, b: Float32Array): number {
  const numbers = Math.min(a.length, b.length)
  let same = 0
  while (same < numbers && a[same] === b[same]) same += 1
  return Math.floor(same / DAB_NUMBERS)
}

/**
 * The dabs of each stroke being drawn, by series (decision 40). Each change
 * of a stroke is simplified as it will be saved, which moves its newest dabs,
 * so the dabs a change shares with the one before have settled and are
 * kept; the rest are drawn on a copy each time. Dabs blend one over another
 * in order, so dabs drawn on the settled ones give the same pixels as
 * drawing them all again. The texture stays in the render cache, which may
 * free it for room like any picture; only which key holds it, and the
 * dabs, are remembered here.
 */
export class KeptDabs {
  readonly #bySeries = new Map<string, Kept>()

  /** Remembers a change's dabs as the latest of `series`, and puts the settled ones drawn in `held` in the cache by its key. */
  keep(
    series: string,
    draw: LayDraw,
    size: TextureSize,
    cache: RenderCache,
    held?: HeldDabs,
  ): void {
    if (held !== undefined) cache.put(held.key, held.texture)
    this.#bySeries.delete(series)
    this.#bySeries.set(series, {
      draw,
      size,
      ...(held === undefined
        ? {}
        : { held: { key: held.key, count: held.count } }),
    })
    for (const oldest of this.#bySeries.keys()) {
      if (this.#bySeries.size <= KEPT_SERIES) break
      this.#bySeries.delete(oldest)
    }
  }

  /** What is known of `draw` from the series' last change, taking its settled dabs out of the cache while `draw` starts with them; undefined when the series is new, or drawn another way or at another size. */
  take(
    series: string,
    draw: LayDraw,
    size: TextureSize,
    cache: RenderCache,
  ): TakenDabs | undefined {
    const kept = this.#bySeries.get(series)
    if (kept === undefined) return undefined
    this.#bySeries.delete(series)
    const fits =
      kept.size.width === size.width &&
      kept.size.height === size.height &&
      sameLook(kept.draw, draw)
    if (!fits) {
      if (kept.held !== undefined) cache.free(kept.held.key)
      return undefined
    }
    const settled = sharedDabs(kept.draw.dabs, draw.dabs)
    const { held } = kept
    if (held === undefined) return { settled }
    if (held.count > settled) {
      cache.free(held.key)
      return { settled }
    }
    const texture = cache.take(held.key)
    if (texture === undefined) return { settled }
    return { settled, texture, drawn: held.count }
  }
}
