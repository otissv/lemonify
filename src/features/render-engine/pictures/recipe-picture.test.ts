import { describe, expect, it } from 'vitest'

import { recipePicture } from '@/features/render-engine/pictures/recipe-picture'
import type { DrawnRecipeStep } from '@/features/render-engine/pictures/recipe-picture'
import { ColourOperation } from '@/features/render-engine/programs'
import { recordingPicture } from '@/features/render-engine/testing/recording-picture'

const AREA = { left: 8, top: 4, width: 30, height: 20 }

function blended(opacity: number): DrawnRecipeStep {
  return {
    kind: 'colour',
    numbers: [ColourOperation.Negate],
    blend: { mode: 'multiply', opacity },
  }
}

describe('a picture with a recipe drawn on it', () => {
  it('works each step out once, however many blended steps there are', () => {
    const input = recordingPicture('input', { width: 64, height: 48 })
    const steps = Array.from({ length: 40 }, (_, index) => blended(index + 1))

    const { nodes, drawn } = recipePicture(input, steps).region(AREA)

    expect(input.asked).toEqual([AREA])
    expect(nodes).toHaveLength(steps.length * 2 + 1)
    expect(new Set(nodes.map(({ key }) => key)).size).toBe(nodes.length)
    expect(nodes.at(-1)?.key).toBe(drawn.key)
    expect(drawn).toMatchObject({ width: AREA.width, height: AREA.height })
  })

  it('names a region by its steps, so another strength makes another picture', () => {
    const input = recordingPicture('input', { width: 64, height: 48 })
    const keyOf = (opacity: number): string =>
      recipePicture(input, [blended(opacity)]).region(AREA).drawn.key
    expect(keyOf(40)).toBe(keyOf(40))
    expect(keyOf(41)).not.toBe(keyOf(40))
  })
})
