import { describe, expect, it } from 'vitest'

import type { Stroke, StrokePoint } from '@/features/painting/stroke'
import { strokeBox } from '@/features/painting/stroke-geometry'
import { markGrowth } from '@/features/painting/stroke-growth'

const BASE: Stroke = {
  tool: 'paint',
  id: '00000000-0000-4000-8000-000000000001',
  colour: '#ff8000',
  brush: { size: 10, hardness: 50, opacity: 60, flow: 40, spacing: 25 },
  points: [[0, 0, 1]],
  clip: [
    [0, 0],
    [400, 0],
    [400, 300],
    [0, 300],
  ],
}
const SCALE = { x: 0.5, y: 0.25 }

function spiral(length: number): StrokePoint[] {
  return Array.from({ length }, (_, index) => [
    200 + index * 0.4 * Math.cos(index / 11),
    150 + index * 0.3 * Math.sin(index / 11),
    1,
  ])
}

describe('the pixels a stroke can touch', () => {
  it('are its path widened by the brush, inside its clip, on whole pixels of the scale', () => {
    const stroke: Stroke = {
      ...BASE,
      points: [
        [10.2, 20, 1],
        [30.2, 500, 1],
      ],
    }

    expect(strokeBox(stroke, SCALE)).toEqual({
      left: 2,
      top: 3,
      right: 18,
      bottom: 75,
    })
    expect(
      strokeBox({ ...stroke, points: [[900, 900, 1]] }, SCALE),
    ).toBeUndefined()
  })

  it('are the same at every move of a stroke being drawn as for the same stroke on its own', () => {
    const path = spiral(500)
    const line = {}

    for (let count = 1; count <= path.length; count += 1) {
      const points = path.slice(0, count)
      const growing: Stroke = { ...BASE, points }
      markGrowth(growing, { line, settled: Math.max(0, count - 30) })

      expect(strokeBox(growing, SCALE)).toEqual(
        strokeBox({ ...BASE, points }, SCALE),
      )
    }
  })

  it('are worked out from all the points again when a stroke being drawn has another brush, or other points, than it had', () => {
    const path = spiral(300)
    const other = spiral(300).map(([x, y, p]): StrokePoint => [x + 40, y, p])
    const line = {}
    const first: Stroke = { ...BASE, points: path }
    markGrowth(first, { line, settled: 250 })
    strokeBox(first, SCALE)

    const wider: Stroke = {
      ...BASE,
      brush: { ...BASE.brush, size: 60 },
      points: path,
    }
    markGrowth(wider, { line, settled: 260 })
    const moved: Stroke = { ...BASE, points: other }
    markGrowth(moved, { line, settled: 270 })

    expect(strokeBox(wider, SCALE)).toEqual(
      strokeBox({ ...wider, points: path }, SCALE),
    )
    expect(strokeBox(moved, SCALE)).toEqual(
      strokeBox({ ...BASE, points: other }, SCALE),
    )
  })
})
