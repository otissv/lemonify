import type { MaskPainting } from '@/features/masks/mask-coverage'
import type { Box } from '@/features/painting/stroke-geometry'

/** How many moves of a stroke being drawn are remembered, for a region drawn again after missing some. */
const MOVES_KEPT = 64

/** Where each move of a stroke being drawn changed the painting at one scale, by the move's number. */
export class PaintingHistory {
  #serial = 0
  readonly #moves = new Map<number, ReadonlyArray<Box>>()

  /** Remembers where a move changed the painting, and gives the move's number. */
  record(parts: ReadonlyArray<Box>): number {
    this.#serial += 1
    this.#moves.set(this.#serial, parts)
    this.#moves.delete(this.#serial - MOVES_KEPT)
    return this.#serial
  }

  /** Where the moves after `from` up to `to` changed the painting; undefined when some of them are forgotten. */
  partsBetween(from: number, to: number): Box[] | undefined {
    const parts: Box[] = []
    for (let move = from + 1; move <= to; move += 1) {
      const changed = this.#moves.get(move)
      if (changed === undefined) return undefined
      parts.push(...changed)
    }
    return parts
  }
}

/** Which painting a drawn painting is: a move of a stroke being drawn, or the painting named by the digest of its last stroke. */
export interface PaintingMark {
  history?: PaintingHistory
  serial: number
  name: string
}

const MARKS = new WeakMap<MaskPainting, PaintingMark>()

export function markPainting(painting: MaskPainting, mark: PaintingMark): void {
  MARKS.set(painting, mark)
}

export function markOf(painting: MaskPainting): PaintingMark | undefined {
  return MARKS.get(painting)
}

/**
 * Where the painting changed from `before` to `now`: nowhere for the same
 * painting, the parts later moves of the same stroke changed, or undefined
 * when that is not known, so everything is taken to have changed.
 */
export function changedParts(
  before: PaintingMark,
  now: PaintingMark,
): Box[] | undefined {
  if (before.history === undefined && now.history === undefined)
    return before.name === now.name ? [] : undefined
  if (before.history !== now.history || now.history === undefined)
    return undefined
  if (before.serial > now.serial) return undefined
  return now.history.partsBetween(before.serial, now.serial)
}

/** Whether any of the parts, each widened by `reach`, meets `box`. */
export function reachesBox(
  parts: ReadonlyArray<Box>,
  reach: { x: number; y: number },
  box: Box,
): boolean {
  for (const part of parts) {
    if (
      part.left - reach.x < box.right &&
      part.right + reach.x > box.left &&
      part.top - reach.y < box.bottom &&
      part.bottom + reach.y > box.top
    )
      return true
  }
  return false
}
