import { describe, expect, it } from 'vitest'

import {
  healSolveStep,
  MAX_HEAL_SOLVE_PIXELS,
} from '@/features/painting/sampled-strokes'

describe("the grid a heal's solve works on", () => {
  it('is every pixel while the area fits in the solve', () => {
    expect(healSolveStep(256, 256)).toBe(1)
    expect(healSolveStep(1, MAX_HEAL_SOLVE_PIXELS)).toBe(1)
  })

  it('takes every second, fourth, ... pixel each way, the fewest that fit, for a larger area', () => {
    expect(healSolveStep(257, 256)).toBe(2)
    expect(healSolveStep(5000, 5000)).toBe(32)
    for (const [width, height] of [
      [300, 240],
      [5000, 5000],
      [100_000, 3],
    ] as const) {
      const step = healSolveStep(width, height)
      expect(
        Math.ceil(width / step) * Math.ceil(height / step),
      ).toBeLessThanOrEqual(MAX_HEAL_SOLVE_PIXELS)
      expect(
        Math.ceil(width / (step / 2)) * Math.ceil(height / (step / 2)),
      ).toBeGreaterThan(step === 1 ? 0 : MAX_HEAL_SOLVE_PIXELS)
    }
  })
})
