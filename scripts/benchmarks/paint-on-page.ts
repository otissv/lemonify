import type { Page } from '@playwright/test'

import {
  FRAME_JOIN_MS,
  framesFrom,
  strokeStats,
  worstSecondFps,
} from './fps-stats.ts'
import type { DragStats, StrokeStats } from './fps-stats.ts'

/** How many moves a short stroke has, one per screen refresh. */
const STROKE_MOVES = 160
/** How long to wait after the pen lifts for the picture to settle. */
const SETTLE_WAIT_MS = 1500
const MS_PER_SECOND = 1000

/** How a stroke ends: after so many moves, or after so long. */
type StrokeLength = { moves: number } | { durationMs: number; shape: DragShape }

/** How a long drag moves: back and forth down the whole picture, or round and round over one small patch. */
export const DragShape = { Spread: 'spread', Scribble: 'scribble' } as const
export type DragShape = (typeof DragShape)[keyof typeof DragShape]

interface StrokeTimes {
  draws: number[]
  start: number
  end: number
}

/**
 * Paints one stroke of synthetic pointer moves inside the page, one per
 * screen refresh, left of the floating tools panel, and gives when the
 * canvas drew. Short strokes run along row `row`; a stroke given a duration
 * zigzags across the picture and drifts down it until the time is up.
 */
async function paint(
  page: Page,
  row: number,
  length: StrokeLength,
): Promise<StrokeTimes> {
  return page.evaluate(
    async ({ row, length, settleWaitMs }) => {
      const bench = window.__engineBench
      if (bench === undefined)
        throw new Error('The benchmark init script did not run.')
      bench.draws = []
      const left = 100
      const width = 800
      const top = 300 + (row % 20) * 35
      const target = document.elementFromPoint(left, top)
      if (target === null)
        throw new Error(`Nothing on the page at ${left}, ${top} to paint on.`)
      const send = (type: string, x: number, y: number): void => {
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            clientX: x,
            clientY: y,
            buttons: type === 'pointerup' ? 0 : 1,
            button: 0,
            pressure: type === 'pointerup' ? 0 : 0.5,
          }),
        )
      }
      const scribbleCentre = { x: 500, y: 650 }
      const pointAt = (move: number): { x: number; y: number } => {
        if ('shape' in length && length.shape === 'scribble') {
          return {
            x:
              scribbleCentre.x +
              Math.cos(move / 6) * 70 +
              Math.sin(move / 17) * 30,
            y: scribbleCentre.y + Math.sin(move / 5) * 70,
          }
        }
        const along = (move * 5) % (2 * width)
        const x = left + (along < width ? along : 2 * width - along)
        const drift = 'durationMs' in length ? (move * 0.5) % 650 : 0
        return { x, y: top + drift + Math.sin(move / 8) * 25 }
      }
      const first = pointAt(0)
      send('pointerdown', first.x, first.y)
      const start = performance.now()
      let move = 0
      await new Promise<void>((done) => {
        const next = (): void => {
          move++
          const { x, y } = pointAt(move)
          send('pointermove', x, y)
          const finished =
            'moves' in length
              ? move >= length.moves
              : performance.now() - start >= length.durationMs
          if (finished) done()
          else requestAnimationFrame(next)
        }
        requestAnimationFrame(next)
      })
      const end = performance.now()
      const last = pointAt(move)
      send('pointerup', last.x, last.y)
      await new Promise((resolve) => setTimeout(resolve, settleWaitMs))
      return { draws: bench.draws, start, end }
    },
    { row, length, settleWaitMs: SETTLE_WAIT_MS },
  )
}

/** One short stroke along row `row`. */
export async function paintStroke(
  page: Page,
  row: number,
): Promise<StrokeStats> {
  const times = await paint(page, row, { moves: STROKE_MOVES })
  return strokeStats({
    frames: framesFrom(times.draws, FRAME_JOIN_MS),
    start: times.start,
    end: times.end,
  })
}

/** One long drag of `seconds` in the given shape. */
export async function paintDrag(
  page: Page,
  shape: DragShape,
  seconds: number,
): Promise<DragStats> {
  const times = await paint(page, 0, {
    durationMs: seconds * MS_PER_SECOND,
    shape,
  })
  const timing = {
    frames: framesFrom(times.draws, FRAME_JOIN_MS),
    start: times.start,
    end: times.end,
  }
  return { ...strokeStats(timing), worstSecondFps: worstSecondFps(timing) }
}
