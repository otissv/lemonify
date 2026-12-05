import { GrowingNumbers } from '@/features/render-engine/growing-numbers'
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
  /** The settled dabs of the series' last change, for the next to be sent without. */
  settled: GrowingNumbers
  held?: { key: string; count: number }
}

/** What is known of a change from the last: how many settled dabs it has (`settled`), and the texture holding the first `drawn` of them, when it was kept. */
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

/**
 * The dabs of each stroke being drawn, by series (decision 40). A change of
 * a stroke being drawn comes with the dabs that stay in every later change
 * of it, its settled ones, apart from the rest after them, which the next
 * change may move as the stroke is simplified as it will be saved. The
 * settled ones are kept: drawn on a texture for the next change to draw
 * only its new ones on, and as numbers, so the next change can be sent
 * without them (decision 43). Dabs blend one over another in order, so dabs
 * drawn on the settled ones give the same pixels as drawing them all
 * again. The texture stays in the render cache, which may free it for room
 * like any picture; only which key holds it, and the dabs, are remembered
 * here.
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
    const settled = this.#settledOf(series, draw)
    this.#bySeries.delete(series)
    this.#bySeries.set(series, {
      draw,
      size,
      settled,
      ...(held === undefined
        ? {}
        : { held: { key: held.key, count: held.count } }),
    })
    for (const oldest of this.#bySeries.keys()) {
      if (this.#bySeries.size <= KEPT_SERIES) break
      this.#bySeries.delete(oldest)
    }
  }

  /**
   * The change whole, for one sent without its first `left` settled dabs:
   * those the series' last change settled put back before the ones it came
   * with. Undefined when the series is not known or settled fewer.
   */
  filled(series: string, draw: LayDraw, left: number): LayDraw | undefined {
    const settled = this.#bySeries.get(series)?.settled
    if (settled === undefined || settled.used < left * DAB_NUMBERS) {
      return undefined
    }
    settled.cut(left * DAB_NUMBERS)
    settled.add(draw.dabs)
    return { ...draw, dabs: settled.view() }
  }

  /** What is known of `draw` from the series' last change, taking its settled dabs out of the cache while `draw` settles at least as many; undefined when the series is new, or drawn another way or at another size. */
  take(
    series: string,
    draw: LayDraw,
    size: TextureSize,
    cache: RenderCache,
  ): TakenDabs | undefined {
    const kept = this.#bySeries.get(series)
    if (kept === undefined) return undefined
    const fits =
      kept.size.width === size.width &&
      kept.size.height === size.height &&
      sameLook(kept.draw, draw)
    if (!fits) {
      this.#bySeries.delete(series)
      if (kept.held !== undefined) cache.free(kept.held.key)
      return undefined
    }
    const settled = draw.dabs.length / DAB_NUMBERS
    const { held } = kept
    delete kept.held
    if (held === undefined) return { settled }
    if (held.count > settled) {
      cache.free(held.key)
      return { settled }
    }
    const texture = cache.take(held.key)
    if (texture === undefined) return { settled }
    return { settled, texture, drawn: held.count }
  }

  /** The numbers to keep a change's settled dabs in: the series' own when they hold them already, as they do for a change filled in from them. */
  #settledOf(series: string, draw: LayDraw): GrowingNumbers {
    const known = this.#bySeries.get(series)?.settled
    const settled = known ?? new GrowingNumbers()
    const view = settled.view()
    const same =
      view.buffer === draw.dabs.buffer &&
      view.byteOffset === draw.dabs.byteOffset &&
      view.length === draw.dabs.length
    if (same) return settled
    settled.cut(0)
    settled.add(draw.dabs)
    return settled
  }
}
