import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DRAW_TIMING_EVENT,
  DRAW_TIMINGS_KEPT,
  DrawStep,
  DrawTimings,
  drawSteps,
  drawTimings,
  reportDrawTiming,
} from '@/features/documents/draw-timings'
import type { DrawSteps } from '@/features/documents/draw-timings'

function steps(each: number): DrawSteps {
  return {
    [DrawStep.Sizes]: each,
    [DrawStep.Plan]: each,
    [DrawStep.Send]: each,
    [DrawStep.Check]: each,
    [DrawStep.Draw]: each,
    [DrawStep.ReadBack]: each,
    [DrawStep.Show]: each,
  }
}

afterEach(() => {
  drawTimings.clear()
})

describe('how long each step of drawing the canvas took', () => {
  it('splits a draw into its steps, what the render took outside the worker being the sending', () => {
    expect(
      drawSteps(
        {
          sizesMs: 1,
          planMs: 2,
          render: { totalMs: 30, checkMs: 3, drawMs: 4, presentMs: 5 },
        },
        6,
      ),
    ).toEqual({
      [DrawStep.Sizes]: 1,
      [DrawStep.Plan]: 2,
      [DrawStep.Send]: 18,
      [DrawStep.Check]: 3,
      [DrawStep.Draw]: 4,
      [DrawStep.ReadBack]: 5,
      [DrawStep.Show]: 6,
    })
  })

  it('never says sending took less than no time', () => {
    const split = drawSteps(
      {
        sizesMs: 0,
        planMs: 0,
        render: { totalMs: 5, checkMs: 3, drawMs: 3, presentMs: 3 },
      },
      0,
    )
    expect(split[DrawStep.Send]).toBe(0)
  })

  it('has no average before a draw is timed', () => {
    expect(new DrawTimings().averages()).toBeUndefined()
  })

  it('averages each step over the draws it keeps', () => {
    const timings = new DrawTimings()
    timings.record(steps(2))
    timings.record(steps(4))
    expect(timings.averages()).toEqual(steps(3))
  })

  it('keeps only the latest draws, so the averages follow what the canvas does now', () => {
    const timings = new DrawTimings()
    timings.record(steps(1000))
    for (let draw = 0; draw < DRAW_TIMINGS_KEPT; draw += 1) {
      timings.record(steps(2))
    }
    expect(timings.averages()).toEqual(steps(2))
  })

  it('forgets every draw when cleared', () => {
    const timings = new DrawTimings()
    timings.record(steps(2))
    timings.clear()
    expect(timings.averages()).toBeUndefined()
  })

  it('keeps a reported draw for the badge and tells the page of it, for tools that measure the canvas', () => {
    const heard = vi.fn()
    const listen = (event: Event): void => {
      if (event instanceof CustomEvent) heard(event.detail)
    }
    window.addEventListener(DRAW_TIMING_EVENT, listen)
    try {
      reportDrawTiming(steps(7))
    } finally {
      window.removeEventListener(DRAW_TIMING_EVENT, listen)
    }
    expect(heard).toHaveBeenCalledWith(steps(7))
    expect(drawTimings.averages()).toEqual(steps(7))
  })
})
