import { z } from 'zod'

import type { DragStats, StrokeStats } from './fps-stats.ts'

/**
 * The share of the screen's own frame rate every stroke and drag must reach:
 * painting keeps up only when it shows a new picture at every refresh, 120 a
 * second on a 120 Hz screen and about 60 on a 60 Hz one.
 */
export const GATE_SHARE = 0.95

const FPS_DECIMALS = 10

/** What the gate asked for and everything that fell below it. */
export const gateResultSchema = z.object({
  minimumFps: z.number().nonnegative(),
  failures: z.array(z.string()),
})

export type GateResult = z.infer<typeof gateResultSchema>

/** The long drags the benchmark paints: one across the picture, one over a small patch. */
export interface Drags {
  spread: DragStats
  scribble: DragStats
}

interface GateInput {
  animationFps: number
  strokes: ReadonlyArray<StrokeStats>
  drags: Drags
}

/** The frame rate the gate asks for on a screen that refreshes `animationFps` times a second. */
export function minimumFps(animationFps: number): number {
  return Math.round(animationFps * GATE_SHARE * FPS_DECIMALS) / FPS_DECIMALS
}

function dragFailures(
  name: string,
  drag: DragStats,
  minimum: number,
): string[] {
  const failures: string[] = []
  if (drag.fps < minimum) failures.push(`${name} drag: ${drag.fps} fps`)
  if (drag.worstSecondFps < minimum) {
    failures.push(`${name} drag, worst second: ${drag.worstSecondFps} fps`)
  }
  return failures
}

/** Checks each stroke, and each drag with its worst second, against the gate. */
export function checkGate({
  animationFps,
  strokes,
  drags,
}: GateInput): GateResult {
  const minimum = minimumFps(animationFps)
  const failures: string[] = []
  for (const [index, stroke] of strokes.entries()) {
    if (stroke.fps < minimum) {
      failures.push(`stroke ${index + 1}: ${stroke.fps} fps`)
    }
  }
  failures.push(...dragFailures('spread', drags.spread, minimum))
  failures.push(...dragFailures('scribble', drags.scribble, minimum))
  return { minimumFps: minimum, failures }
}
