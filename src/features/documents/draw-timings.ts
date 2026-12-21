import type { RenderTiming } from '@/features/render-engine/render-engine-client'

/** The steps of drawing the canvas once, in the order they happen. */
export const DrawStep = {
  /** Learning the size of every picture the plan draws from. */
  Sizes: 'sizes',
  /** Working out what the engine is to draw: the render graph of the tiles on screen. */
  Plan: 'plan',
  /** Everything of the render outside the worker's own work: the request copied over to it, the wait until it starts, images it asks for, and the frames coming back. */
  Send: 'send',
  /** The worker reading and checking the request. */
  Check: 'check',
  /** The worker giving the GPU its passes. */
  Draw: 'draw',
  /** The GPU finishing those passes, and the frames read back from the engine's canvas. */
  ReadBack: 'read-back',
  /** The page putting the frames on screen: each tile drawing its frame, and React laying out anything that changed with them. */
  Show: 'show',
} as const

export type DrawStep = (typeof DrawStep)[keyof typeof DrawStep]

/** The steps, in the order they happen. */
export const DRAW_STEPS: ReadonlyArray<DrawStep> = Object.values(DrawStep)

/** How long each step of one draw took, in milliseconds. */
export type DrawSteps = Readonly<Record<DrawStep, number>>

/** What a draw measured before its picture was shown. */
export interface DrawTiming {
  sizesMs: number
  planMs: number
  render: RenderTiming
}

/** How many of the latest draws the averages are taken over. */
export const DRAW_TIMINGS_KEPT = 30

/** The event the page is sent for each draw timed, its `detail` the draw's `DrawSteps`, so a tool that measures the canvas, as the engine benchmark does, can read them. */
export const DRAW_TIMING_EVENT = 'lemonify:draw-timing'

/** A draw split into its steps, given how long showing its picture took. */
export function drawSteps(timing: DrawTiming, showMs: number): DrawSteps {
  const { render } = timing
  const worker = render.checkMs + render.drawMs + render.presentMs
  return {
    [DrawStep.Sizes]: timing.sizesMs,
    [DrawStep.Plan]: timing.planMs,
    [DrawStep.Send]: Math.max(0, render.totalMs - worker),
    [DrawStep.Check]: render.checkMs,
    [DrawStep.Draw]: render.drawMs,
    [DrawStep.ReadBack]: render.presentMs,
    [DrawStep.Show]: showMs,
  }
}

/** The steps of the latest draws, to say how long each takes on average. */
export class DrawTimings {
  readonly #draws: DrawSteps[] = []

  record(steps: DrawSteps): void {
    this.#draws.push(steps)
    if (this.#draws.length > DRAW_TIMINGS_KEPT) this.#draws.shift()
  }

  /** Each step's average over the draws kept; undefined before any draw is timed. */
  averages(): DrawSteps | undefined {
    const count = this.#draws.length
    if (count === 0) return undefined
    const average = (step: DrawStep): number => {
      let sum = 0
      for (const draw of this.#draws) sum += draw[step]
      return sum / count
    }
    return {
      [DrawStep.Sizes]: average(DrawStep.Sizes),
      [DrawStep.Plan]: average(DrawStep.Plan),
      [DrawStep.Send]: average(DrawStep.Send),
      [DrawStep.Check]: average(DrawStep.Check),
      [DrawStep.Draw]: average(DrawStep.Draw),
      [DrawStep.ReadBack]: average(DrawStep.ReadBack),
      [DrawStep.Show]: average(DrawStep.Show),
    }
  }

  clear(): void {
    this.#draws.length = 0
  }
}

/** The draws of the canvas timed while debugging (`?debug=true`). */
export const drawTimings = new DrawTimings()

/** Keeps a timed draw for the debugging badge, and tells the page of it. */
export function reportDrawTiming(steps: DrawSteps): void {
  drawTimings.record(steps)
  window.dispatchEvent(new CustomEvent(DRAW_TIMING_EVENT, { detail: steps }))
}
