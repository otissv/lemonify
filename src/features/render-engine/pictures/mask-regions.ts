import type { MaskPainting } from '@/features/masks/mask-coverage'
import type { Box } from '@/features/painting/stroke-geometry'
import {
  changedParts,
  markOf,
  reachesBox,
} from '@/features/render-engine/pictures/painting-changes'
import type { PaintingMark } from '@/features/render-engine/pictures/painting-changes'
import type { RenderNode } from '@/features/render-engine/render-graph'

/** How many regions of masks drawn are remembered, with the painting each was worked out with. */
const REGIONS_KEPT = 512
/** How many worked-out regions are kept to be given again while their part of the painting is unchanged. */
const NODES_KEPT = 64

const REGIONS = new Map<string, { mark: PaintingMark; key: string }>()
const NODES = new Map<string, RenderNode>()

function keep<T>(
  kept: Map<string, T>,
  name: string,
  value: T,
  most: number,
): void {
  kept.delete(name)
  kept.set(name, value)
  for (const oldest of kept.keys()) {
    if (kept.size <= most) break
    kept.delete(oldest)
  }
}

/**
 * A region of a painted mask's coverage (masks decision 23): the one worked
 * out before, under the same key, while no move of the stroke being drawn
 * since then reached it (its changes widened by how far the mask's steps
 * read, `reach`), so a move works out again only the regions it changed and
 * the engine draws the others from what it has. `region` names everything
 * about the region but its painting; `key` names it with the painting as it
 * is now, which `make` works it out under.
 */
export function paintedRegion(
  region: string,
  painting: MaskPainting | undefined,
  reach: { x: number; y: number },
  box: Box,
  key: string,
  make: (key: string) => RenderNode,
): RenderNode {
  const mark = painting === undefined ? undefined : markOf(painting)
  if (mark === undefined) return make(key)
  const before = REGIONS.get(region)
  if (before !== undefined) {
    const parts = changedParts(before.mark, mark)
    const kept = NODES.get(before.key)
    if (
      parts !== undefined &&
      kept !== undefined &&
      !reachesBox(parts, reach, box)
    ) {
      keep(REGIONS, region, { mark, key: before.key }, REGIONS_KEPT)
      keep(NODES, before.key, kept, NODES_KEPT)
      return kept
    }
  }
  const made = make(key)
  keep(REGIONS, region, { mark, key }, REGIONS_KEPT)
  keep(NODES, key, made, NODES_KEPT)
  return made
}
