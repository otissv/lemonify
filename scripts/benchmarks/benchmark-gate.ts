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

/** The long drags the benchmark painted: one across the picture, one over a small patch; a run asked for only some parts has only those. */
export interface Drags {
  spread?: DragStats
  scribble?: DragStats
}

interface GateInput {
  animationFps: number
  strokes: ReadonlyArray<StrokeStats>
  drags: Drags
}

/** The refresh rates screens are made with, in hertz. */
const REFRESH_RATES = [50, 60, 75, 90, 100, 120, 144, 165, 240] as const

/** The screen's refresh rate: the made rate nearest the page's measured animation rate, which reads a few frames high or low from run to run. */
export function refreshRate(animationFps: number): number {
  let nearest: number = REFRESH_RATES[0]
  for (const rate of REFRESH_RATES) {
    if (Math.abs(rate - animationFps) < Math.abs(nearest - animationFps)) {
      nearest = rate
    }
  }
  return nearest
}

/** The frame rate the gate asks for on a screen whose animation runs `animationFps` times a second. */
export function minimumFps(animationFps: number): number {
  return (
    Math.round(refreshRate(animationFps) * GATE_SHARE * FPS_DECIMALS) /
    FPS_DECIMALS
  )
}

function dragFailures(
  name: string,
  drag: DragStats | undefined,
  minimum: number,
): string[] {
  const failures: string[] = []
  if (drag === undefined) return failures
  if (drag.fps < minimum) failures.push(`${name} drag: ${drag.fps} fps`)
  if (drag.worstSecondFps < minimum) {
    failures.push(`${name} drag, worst second: ${drag.worstSecondFps} fps`)
  }
  return failures
}

/** Checks each stroke, and each drag with its worst second, against the gate: whichever of them the run painted. */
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
