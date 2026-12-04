import { z } from 'zod'

/**
 * Turns the times the canvas drew a picture into frames, and frames into the
 * figures the engine benchmark reports (docs/benchmarks.md).
 */

/** One frame is several tiles drawn together; draws closer than this to the frame's first draw belong to it. */
export const FRAME_JOIN_MS = 4

export interface StrokeTiming {
  /** When each frame was drawn, in `performance.now()` milliseconds, oldest first. */
  frames: ReadonlyArray<number>
  /** When the first move of the stroke was sent. */
  start: number
  /** When the last move of the stroke was sent. */
  end: number
}

export const strokeStatsSchema = z.object({
  strokeMs: z.number().int().nonnegative(),
  /** Frames drawn during the stroke, per second of the stroke. */
  fps: z.number().nonnegative(),
  medianGapMs: z.number().int().nonnegative(),
  maxGapMs: z.number().int().nonnegative(),
  /** From the last move to the last frame; null when nothing was drawn. */
  settleMs: z.number().int().nullable(),
})

export type StrokeStats = z.infer<typeof strokeStatsSchema>

/** The long drag's figures: a stroke's, and the fewest frames in any one second of it. */
export const dragStatsSchema = strokeStatsSchema.extend({
  worstSecondFps: z.number().nonnegative(),
})

export type DragStats = z.infer<typeof dragStatsSchema>

const MS_PER_SECOND = 1000
const FPS_DECIMALS = 10

/** Groups draw times into frames, each starting at its first draw. */
export function framesFrom(
  draws: ReadonlyArray<number>,
  joinMs: number,
): number[] {
  const frames: number[] = []
  for (const time of draws) {
    const last = frames.at(-1)
    if (last === undefined || time - last > joinMs) frames.push(time)
  }
  return frames
}

function gapsBetween(times: ReadonlyArray<number>): number[] {
  const gaps: number[] = []
  for (let index = 1; index < times.length; index++) {
    const previous = times[index - 1]
    const current = times[index]
    if (previous !== undefined && current !== undefined)
      gaps.push(current - previous)
  }
  return gaps.sort((a, b) => a - b)
}

/** The figures for one stroke. */
export function strokeStats({ frames, start, end }: StrokeTiming): StrokeStats {
  const strokeMs = end - start
  const during = frames.filter((time) => time >= start && time <= end)
  const gaps = gapsBetween(during)
  const lastFrame = frames.at(-1)
  return {
    strokeMs: Math.round(strokeMs),
    fps:
      Math.round((during.length / (strokeMs / MS_PER_SECOND)) * FPS_DECIMALS) /
      FPS_DECIMALS,
    medianGapMs: Math.round(gaps[gaps.length >> 1] ?? 0),
    maxGapMs: Math.round(gaps.at(-1) ?? 0),
    settleMs: lastFrame === undefined ? null : Math.round(lastFrame - end),
  }
}

/** How often the worst second is looked for along a drag. */
const WORST_SECOND_STEP_MS = 100

function framesBetween(
  frames: ReadonlyArray<number>,
  from: number,
  to: number,
): number {
  let count = 0
  for (const time of frames) if (time >= from && time < to) count++
  return count
}

/**
 * The fewest frames shown in any second of the stroke, looked at every
 * tenth of a second along it, so a slow patch shows even when the rest of
 * the stroke keeps up. A stroke shorter than a second gives its own rate.
 */
export function worstSecondFps({ frames, start, end }: StrokeTiming): number {
  const strokeMs = end - start
  if (strokeMs < MS_PER_SECOND) {
    const during = framesBetween(frames, start, end + 1)
    return (
      Math.round((during / (strokeMs / MS_PER_SECOND)) * FPS_DECIMALS) /
      FPS_DECIMALS
    )
  }
  let worst = Number.POSITIVE_INFINITY
  for (
    let from = start;
    from + MS_PER_SECOND <= end;
    from += WORST_SECOND_STEP_MS
  ) {
    worst = Math.min(worst, framesBetween(frames, from, from + MS_PER_SECOND))
  }
  return worst
}
